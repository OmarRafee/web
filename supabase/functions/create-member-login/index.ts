import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function digits(value: string) { return value.replace(/[^0-9]/g, ""); }
function temporaryPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const raw = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return `Gym-${raw.slice(0, 8)}-${raw.slice(8, 16)}!`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "METHOD_NOT_ALLOWED" });
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = req.headers.get("Authorization") ?? "";
  if (!url || !anonKey || !serviceKey || !authorization.startsWith("Bearer ")) return reply(401, { error: "AUTH_REQUIRED" });

  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: callerData, error: callerError } = await caller.auth.getUser();
  if (callerError || !callerData.user) return reply(401, { error: "AUTH_REQUIRED" });
  const input = await req.json().catch(() => ({}));
  const memberId = typeof input.member_id === "string" ? input.member_id : "";
  if (!memberId) return reply(400, { error: "MEMBER_ID_REQUIRED" });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: member, error: memberError } = await admin.from("members")
    .select("id,organization_id,home_branch_id,phone,phone_normalized,status")
    .eq("id", memberId).maybeSingle();
  if (memberError || !member) return reply(404, { error: "MEMBER_NOT_FOUND" });
  if (member.status !== "active") return reply(409, { error: "MEMBER_NOT_ACTIVE" });

  const { data: staff } = await admin.from("organization_users")
    .select("id,role,status").eq("organization_id", member.organization_id)
    .eq("user_id", callerData.user.id).eq("status", "active").maybeSingle();
  if (!staff || !["owner", "manager", "branch_manager", "receptionist"].includes(staff.role)) return reply(403, { error: "STAFF_PERMISSION_REQUIRED" });
  if (staff.role === "branch_manager") {
    if (!member.home_branch_id) return reply(403, { error: "BRANCH_ACCESS_REQUIRED" });
    const { data: access } = await admin.from("user_branch_access").select("id")
      .eq("organization_user_id", staff.id).eq("organization_id", member.organization_id)
      .eq("branch_id", member.home_branch_id).maybeSingle();
    if (!access) return reply(403, { error: "BRANCH_ACCESS_REQUIRED" });
  }

  const phone = typeof member.phone === "string" ? member.phone : "";
  const normalizedDigits = digits(phone);
  if (!/^201[0125][0-9]{8}$/.test(normalizedDigits)) {
    return reply(400, { error: "MEMBER_PHONE_INVALID", message: "Save a valid Egyptian mobile number in international format (+201XXXXXXXXX) first." });
  }
  const phoneE164 = `+${normalizedDigits}`;
  if (member.phone_normalized && digits(member.phone_normalized) !== normalizedDigits) return reply(409, { error: "PHONE_NORMALIZATION_MISMATCH" });

  const { data: linked } = await admin.from("member_user_links").select("user_id")
    .eq("organization_id", member.organization_id).eq("member_id", member.id).is("revoked_at", null).maybeSingle();
  if (linked?.user_id) return reply(409, { error: "MEMBER_ACCOUNT_ALREADY_LINKED", message: "This member already has a linked login. Use the administrator password-reset action instead." });

  const { data: existingRequest } = await admin.from("member_account_requests").select("id,status")
    .eq("organization_id", member.organization_id).eq("phone_normalized", normalizedDigits)
    .in("status", ["pending", "approved"]).maybeSingle();
  if (existingRequest) return reply(409, { error: "MEMBER_ACCOUNT_REQUEST_EXISTS", message: "An account request already exists for this phone number." });

  const email = `phone-${normalizedDigits}@members.gymos.invalid`;
  const password = temporaryPassword();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email, email_confirm: true, phone: phoneE164, phone_confirm: true, password,
    user_metadata: { account_type: "gym_member", member_id: member.id, organization_id: member.organization_id },
    app_metadata: { auth_method: "phone_password_alias", force_password_change: true, force_password_change_after: new Date(Date.now() + 2000).toISOString() },
  });
  if (createError || !created.user) return reply(409, { error: "AUTH_ACCOUNT_CREATE_FAILED", message: createError?.message ?? "Could not create the login account. The phone number may already have an authentication account." });

  const { error: requestError } = await admin.from("member_account_requests").insert({
    organization_id: member.organization_id, user_id: created.user.id, phone_normalized: normalizedDigits, status: "pending",
  });
  if (requestError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return reply(500, { error: "ACCOUNT_REQUEST_CREATE_FAILED", message: requestError.message });
  }
  return reply(200, { created: true, phone: phoneE164, temporary_password: password, approval_required: true,
    message: "Member login created. The account stays pending until an administrator approves it." });
});