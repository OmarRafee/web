import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'METHOD_NOT_ALLOWED' });
  const url = Deno.env.get('SUPABASE_URL'), anonKey = Deno.env.get('SUPABASE_ANON_KEY'), serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = req.headers.get('Authorization') ?? '';
  if (!url || !anonKey || !serviceKey || !authorization.startsWith('Bearer ')) return reply(401, { error: 'AUTH_REQUIRED' });
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: callerData, error: callerError } = await caller.auth.getUser();
  if (callerError || !callerData.user) return reply(401, { error: 'AUTH_REQUIRED' });
  const input = await req.json().catch(() => ({}));
  const memberId = typeof input.member_id === 'string' ? input.member_id : '';
  const temporaryPassword = typeof input.temporary_password === 'string' ? input.temporary_password : '';
  if (!memberId) return reply(400, { error: 'MEMBER_ID_REQUIRED' });
  if (temporaryPassword.length < 10 || temporaryPassword.length > 72) return reply(400, { error: 'PASSWORD_POLICY', message: 'Use a temporary password between 10 and 72 characters.' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: member } = await admin.from('members').select('id,organization_id,home_branch_id').eq('id', memberId).maybeSingle();
  if (!member) return reply(404, { error: 'MEMBER_NOT_FOUND' });
  const { data: staff } = await admin.from('organization_users').select('id,role,status')
    .eq('organization_id', member.organization_id).eq('user_id', callerData.user.id).eq('status', 'active').maybeSingle();
  if (!staff || !['owner', 'manager', 'branch_manager'].includes(staff.role)) return reply(403, { error: 'MANAGER_PERMISSION_REQUIRED' });
  if (staff.role === 'branch_manager') {
    if (!member.home_branch_id) return reply(403, { error: 'BRANCH_ACCESS_REQUIRED' });
    const { data: access } = await admin.from('user_branch_access').select('id')
      .eq('organization_user_id', staff.id).eq('organization_id', member.organization_id)
      .eq('branch_id', member.home_branch_id).maybeSingle();
    if (!access) return reply(403, { error: 'BRANCH_ACCESS_REQUIRED' });
  }
  const { data: link } = await admin.from('member_user_links').select('user_id')
    .eq('organization_id', member.organization_id).eq('member_id', member.id).is('revoked_at', null).maybeSingle();
  if (!link?.user_id) return reply(409, { error: 'MEMBER_ACCOUNT_NOT_LINKED', message: 'This member has not linked a GymOS account yet.' });
  const { data: authData, error: userError } = await admin.auth.admin.getUserById(link.user_id);
  if (userError || !authData.user) return reply(404, { error: 'AUTH_USER_NOT_FOUND' });
  const metadata = authData.user.app_metadata ?? {};
  const { error: updateError } = await admin.auth.admin.updateUserById(link.user_id, {
    password: temporaryPassword,
    app_metadata: { ...metadata, force_password_change: true, force_password_change_after: new Date(Date.now() + 2000).toISOString() },
  });
  if (updateError) return reply(502, { error: 'PASSWORD_RESET_FAILED', message: updateError.message });
  return reply(200, { reset: true, force_password_change: true, message: 'Temporary password set. The member must change it after signing in.' });
});
