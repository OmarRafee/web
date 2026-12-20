import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
function normalizePhone(value: string) { return value.replace(/[^0-9]/g, ''); }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'METHOD_NOT_ALLOWED' });

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/, '');
  if (!url || !anonKey || !serviceKey || !token) return reply(401, { error: 'AUTH_REQUIRED' });

  const auth = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data: authData, error: authError } = await auth.auth.getUser(token);
  if (authError || !authData.user) return reply(401, { error: 'AUTH_REQUIRED' });

  const body = await req.json().catch(() => ({}));
  const requestId = typeof body.request_id === 'string' ? body.request_id : '';
  const action = body.action === 'approve' || body.action === 'reject' ? body.action : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
  if (!requestId || !action) return reply(400, { error: 'REQUEST_ID_AND_ACTION_REQUIRED' });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: request, error: requestError } = await admin.from('member_account_requests')
    .select('id,organization_id,user_id,phone_normalized,first_name,last_name,status')
    .eq('id', requestId).maybeSingle();
  if (requestError || !request) {
    console.error('Member account request lookup failed:', requestError?.message ?? 'Request not found');
    return reply(404, { error: 'REQUEST_NOT_FOUND', message: 'This account request no longer exists. Refresh the pending requests and try again.' });
  }

  const { data: staff } = await admin.from('organization_users')
    .select('role,status').eq('organization_id', request.organization_id)
    .eq('user_id', authData.user.id).eq('status', 'active').maybeSingle();
  if (!staff || !['owner', 'manager'].includes(staff.role)) return reply(403, { error: 'OWNER_OR_MANAGER_REQUIRED' });
  if (request.status !== 'pending') return reply(409, { error: 'REQUEST_ALREADY_REVIEWED' });

  if (action === 'reject') {
    const { error } = await admin.from('member_account_requests').update({
      status: 'rejected', reviewed_by: authData.user.id, reviewed_at: new Date().toISOString(),
      rejection_reason: reason || 'Please contact the gym reception.'
    }).eq('id', requestId).eq('status', 'pending');
    if (error) return reply(500, { error: 'REQUEST_REJECTION_FAILED' });
    return reply(200, { status: 'rejected' });
  }

  const { data: members, error: memberError } = await admin.from('members')
    .select('id,status,phone_normalized')
    .eq('organization_id', request.organization_id)
    .eq('phone_normalized', request.phone_normalized)
    .limit(3);
  if (memberError) {
    console.error('Member lookup failed during approval:', memberError.message);
    return reply(500, { error: 'MEMBER_LOOKUP_FAILED', message: 'Could not check existing gym records. Please try again.' });
  }
  if ((members?.length ?? 0) > 1) return reply(409, { error: 'PHONE_MATCHES_MULTIPLE_MEMBERS', message: 'This phone number is assigned to multiple member records. Resolve the duplicates before approving.' });

  let member = members?.[0] ?? null;
  if (member && member.status !== 'active') return reply(403, { error: 'MEMBER_RECORD_NOT_ACTIVE', message: 'The matching gym member record is inactive. Activate it before approving.' });

  // A member can register before reception creates their gym record.
  // Approval creates a minimal member profile automatically in the gym's active default branch.
  if (!member) {
    const { data: applicantResult, error: applicantError } = await admin.auth.admin.getUserById(request.user_id);
    if (applicantError || !applicantResult.user) {
      console.error('Applicant profile lookup failed:', applicantError?.message ?? 'User not found');
      return reply(500, { error: 'APPLICANT_PROFILE_LOOKUP_FAILED', message: 'Could not read the applicant name. Please try again.' });
    }
    const metadata = applicantResult.user.user_metadata ?? {};
    const fullName = typeof metadata.full_name === 'string' ? metadata.full_name.trim() : '';
    const nameParts = fullName.split(/\\s+/).filter(Boolean);
    const firstName = typeof metadata.first_name === 'string' && metadata.first_name.trim()
      ? metadata.first_name.trim().slice(0, 80)
      : (nameParts[0] ?? 'New').slice(0, 80);
    const lastName = typeof metadata.last_name === 'string' && metadata.last_name.trim()
      ? metadata.last_name.trim().slice(0, 80)
      : (nameParts.slice(1).join(' ') || 'Member').slice(0, 80);
    const { data: branch, error: branchError } = await admin.from('branches')
      .select('id').eq('organization_id', request.organization_id)
      .eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (branchError || !branch) {
      console.error('No active branch available for auto-created member:', branchError?.message);
      return reply(409, { error: 'NO_ACTIVE_BRANCH', message: 'This gym has no active branch. Activate a branch before approving member accounts.' });
    }
    const generatedMemberNumber = 'APP-' + crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase();
    const { data: createdMember, error: createMemberError } = await admin.from('members').insert({
      organization_id: request.organization_id,
      home_branch_id: branch.id,
      member_number: generatedMemberNumber,
      first_name: firstName,
      last_name: lastName,
      phone: '+' + request.phone_normalized,
      status: 'active',
    }).select('id,status,phone_normalized').single();
    if (createMemberError || !createdMember) {
      console.error('Automatic member record creation failed:', createMemberError?.message);
      return reply(500, { error: 'AUTO_MEMBER_CREATE_FAILED', message: 'Could not create the member profile automatically. Please try again or contact support.' });
    }
    member = createdMember;
  }

  const { data: links, error: linkError } = await admin.from('member_user_links')
    .select('id,user_id,member_id').eq('organization_id', request.organization_id)
    .is('revoked_at', null).or(`member_id.eq.${member.id},user_id.eq.${request.user_id}`).limit(2);
  if (linkError) return reply(500, { error: 'LINK_CHECK_FAILED', message: 'Could not verify existing account links. Please try again.' });
  if (links?.length) {
    const alreadyLinked = links.length === 1 && links[0].member_id === member.id && links[0].user_id === request.user_id;
    if (!alreadyLinked) return reply(409, { error: 'MEMBER_OR_ACCOUNT_ALREADY_LINKED', message: 'This member or account is already linked. Contact the gym administrator.' });
  }

  const { error: updateError } = await admin.from('member_account_requests').update({
    status: 'approved', member_id: member.id, reviewed_by: authData.user.id,
    reviewed_at: new Date().toISOString(), rejection_reason: null
  }).eq('id', requestId).eq('status', 'pending');
  if (updateError) {
    console.error('Member account approval update failed:', updateError.message);
    return reply(500, { error: 'REQUEST_APPROVAL_FAILED', message: 'The member profile was prepared, but the request could not be approved. Refresh and retry.' });
  }
  return reply(200, { status: 'approved', member_id: member.id, member_created_automatically: !members?.length });
});