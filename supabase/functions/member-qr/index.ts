import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders, getBearer, hash, reply } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'METHOD_NOT_ALLOWED' });
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const bearer = getBearer(req);
  if (!url || !anonKey || !serviceKey || !bearer) return reply(401, { error: 'AUTH_REQUIRED' });

  const auth = createClient(url, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
  const { data: userData } = await auth.auth.getUser();
  if (!userData.user) return reply(401, { error: 'AUTH_REQUIRED' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: link } = await admin.from('member_user_links').select('organization_id,member_id').eq('user_id', userData.user.id).is('revoked_at', null).maybeSingle();
  if (!link) return reply(403, { error: 'MEMBER_ACCOUNT_NOT_LINKED' });
  const now = new Date().toISOString();
  const { data: membership, error: membershipError } = await admin.from('memberships')
    .select('id')
    .eq('member_id', link.member_id)
    .eq('status', 'active')
    .lte('starts_at', now)
    .gte('ends_at', now)
    .limit(1)
    .maybeSingle();
  if (membershipError) return reply(500, { error: 'MEMBERSHIP_LOOKUP_FAILED' });

  // A member who is already inside must still be able to generate a pass to leave,
  // even if their subscription expired or was frozen while they were at the gym.
  const { data: lastAttendance, error: attendanceError } = await admin.from('attendance_events')
    .select('event_type')
    .eq('member_id', link.member_id)
    .in('event_type', ['check_in', 'check_out'])
    .order('occurred_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (attendanceError) return reply(500, { error: 'ATTENDANCE_LOOKUP_FAILED' });
  const alreadyInside = lastAttendance?.event_type === 'check_in';
  const { data: member, error: memberError } = await admin.from('members')
    .select('status')
    .eq('id', link.member_id)
    .maybeSingle();
  if (memberError || !member) return reply(404, { error: 'MEMBER_NOT_FOUND' });
  if (!alreadyInside && member.status !== 'active') return reply(403, { error: 'MEMBER_NOT_ACTIVE' });
  if (!membership && !alreadyInside) return reply(403, { error: 'ACTIVE_MEMBERSHIP_REQUIRED' });

  const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
  const expiresAt = new Date(Date.now() + 30_000).toISOString();
  const { error } = await admin.from('qr_credentials').insert({ organization_id: link.organization_id, member_id: link.member_id, token_hash: await hash(token), expires_at: expiresAt });
  if (error) return reply(500, { error: 'QR_CREATE_FAILED' });
  return reply(200, { qr: `GYMOS1:${token}`, expires_at: expiresAt });
});
