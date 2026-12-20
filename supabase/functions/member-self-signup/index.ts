import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.58.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function normalizeEgyptianPhone(value: string) {
  let normalized = value.replace(/[^0-9]/g, "");
  if (normalized.startsWith("0020")) normalized = normalized.slice(2);
  if (normalized.startsWith("0") && normalized.length === 11) normalized = "2" + normalized;
  return /^201[0125][0-9]{8}$/.test(normalized) ? normalized : "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "METHOD_NOT_ALLOWED" });

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return reply(500, { error: "AUTH_SERVICE_NOT_CONFIGURED" });

  const body = await req.json().catch(() => ({}));
  const rawPhone = typeof body.phone === "string" ? body.phone : "";
  const password = typeof body.password === "string" ? body.password : "";
  const firstName = typeof body.first_name === "string" ? body.first_name.trim() : "";
  const lastName = typeof body.last_name === "string" ? body.last_name.trim() : "";
  const normalized = normalizeEgyptianPhone(rawPhone);

  if (!normalized) {
    return reply(400, {
      error: "INVALID_EGYPTIAN_PHONE",
      message: "Enter a valid Egyptian mobile number, for example 01012345678.",
    });
  }
  if (!firstName || !lastName || firstName.length > 80 || lastName.length > 80) {
    return reply(400, {
      error: "MEMBER_NAME_REQUIRED",
      message: "Enter your first and last name (up to 80 characters each).",
    });
  }
  if (password.length < 8 || password.length > 72) {
    return reply(400, {
      error: "PASSWORD_LENGTH_INVALID",
      message: "Use a password between 8 and 72 characters.",
    });
  }

  const admin = createClient(url, service, { auth: { persistSession: false } });

  // If staff has already created the member, attach the request to that record.
  // Otherwise, allow the client to register first; staff can create the member
  // with this same phone number and approve the request afterwards.
  const { data: matches, error: lookupError } = await admin
    .from("members")
    .select("id,organization_id,status")
    .eq("phone_normalized", normalized)
    .limit(3);

  if (lookupError) {
    return reply(500, { error: "MEMBER_LOOKUP_FAILED", message: lookupError.message });
  }
  if ((matches?.length ?? 0) > 1) {
    return reply(409, {
      error: "PHONE_MATCHES_MULTIPLE_MEMBERS",
      message: "This number matches multiple gym records. Contact reception.",
    });
  }

  const member = matches?.[0] ?? null;
  if (member && member.status !== "active") {
    return reply(403, { error: "MEMBER_NOT_ACTIVE", message: "This gym member record is not active." });
  }

  let organizationId = member?.organization_id ?? null;
  if (!organizationId) {
    const { data: organizations, error: organizationError } = await admin
      .from("organizations")
      .select("id")
      .eq("status", "active")
      .order("created_at", { ascending: true })
      .limit(2);

    if (organizationError) {
      return reply(500, { error: "GYM_LOOKUP_FAILED", message: organizationError.message });
    }
    if (!organizations?.length) {
      return reply(503, { error: "NO_ACTIVE_GYM", message: "Gym registration is temporarily unavailable." });
    }
    if (organizations.length > 1) {
      return reply(409, {
        error: "GYM_SELECTION_REQUIRED",
        message: "Choose your gym before creating an account. Contact the gym for its registration link.",
      });
    }
    organizationId = organizations[0].id;
  }

  if (member) {
    const { data: existingLink, error: linkError } = await admin
      .from("member_user_links")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("member_id", member.id)
      .is("revoked_at", null)
      .maybeSingle();

    if (linkError) {
      return reply(500, { error: "MEMBER_LINK_LOOKUP_FAILED", message: linkError.message });
    }
    if (existingLink) {
      return reply(409, {
        error: "MEMBER_ALREADY_LINKED",
        message: "This membership already has an account. Contact reception to reset its password.",
      });
    }
  }

  const { data: prior, error: priorError } = await admin
    .from("member_account_requests")
    .select("id,status")
    .eq("organization_id", organizationId)
    .eq("phone_normalized", normalized)
    .maybeSingle();

  if (priorError) {
    return reply(500, { error: "ACCOUNT_REQUEST_LOOKUP_FAILED", message: priorError.message });
  }
  if (prior) {
    const message = prior.status === "pending"
      ? "An account request for this number is already waiting for gym approval."
      : prior.status === "approved"
        ? "An account already exists for this number. Sign in or contact reception to reset the password."
        : "A previous request for this number was rejected. Please contact the gym reception.";
    return reply(409, { error: "ACCOUNT_REQUEST_EXISTS", message });
  }

  const email = `phone-${normalized}@members.gymos.invalid`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    phone: `+${normalized}`,
    phone_confirm: true,
    password,
    user_metadata: {
      account_type: "gym_member",
      organization_id: organizationId,
      first_name: firstName,
      last_name: lastName,
      full_name: firstName + " " + lastName,
      ...(member ? { member_id: member.id } : {}),
    },
    app_metadata: { auth_method: "phone_password_alias" },
  });

  if (createError || !created.user) {
    return reply(409, {
      error: "ACCOUNT_CREATE_FAILED",
      message: createError?.message ?? "Could not create this account. The mobile number may already be registered.",
    });
  }

  const { error: requestError } = await admin.from("member_account_requests").insert({
    organization_id: organizationId,
    user_id: created.user.id,
    member_id: member?.id ?? null,
    phone_normalized: normalized,
    first_name: firstName,
    last_name: lastName,
    status: "pending",
  });

  if (requestError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return reply(500, {
      error: "ACCOUNT_REQUEST_CREATE_FAILED",
      message: requestError.message,
    });
  }

  const localPhone = "0" + normalized.slice(2);
  return reply(200, {
    created: true,
    status: "pending",
    phone: localPhone,
    message: "Account created. You can sign in after the gym approves your request.",
  });
});