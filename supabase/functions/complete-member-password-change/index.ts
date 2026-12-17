import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
function reply(status: number, body: Record<string, unknown>) { return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }); }
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'METHOD_NOT_ALLOWED' });
  const url = Deno.env.get('SUPABASE_URL'), anonKey = Deno.env.get('SUPABASE_ANON_KEY'), serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = req.headers.get('Authorization') ?? '';
  if (!url || !anonKey || !serviceKey || !authorization.startsWith('Bearer ')) return reply(401, { error: 'AUTH_REQUIRED' });
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data, error } = await caller.auth.getUser();
  if (error || !data.user) return reply(401, { error: 'AUTH_REQUIRED' });
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: currentUser, error: currentError } = await admin.auth.admin.getUserById(data.user.id);
  if (currentError || !currentUser.user) return reply(404, { error: 'AUTH_USER_NOT_FOUND' });
  const metadata = currentUser.user.app_metadata ?? {};
  if (metadata.force_password_change !== true) return reply(200, { completed: true });
  const requiredAfter = Date.parse(String(metadata.force_password_change_after ?? ''));
  const passwordUpdatedAt = Date.parse(currentUser.user.updated_at ?? '');
  if (!Number.isFinite(requiredAfter) || !Number.isFinite(passwordUpdatedAt) || passwordUpdatedAt <= requiredAfter) {
    return reply(409, { error: 'PASSWORD_CHANGE_NOT_CONFIRMED', message: 'Save a new password before continuing.' });
  }
  const { force_password_change_after: _marker, ...remainingMetadata } = metadata;
  const { error: updateError } = await admin.auth.admin.updateUserById(data.user.id, { app_metadata: { ...remainingMetadata, force_password_change: false } });
  if (updateError) return reply(500, { error: 'PASSWORD_CHANGE_FLAG_UPDATE_FAILED' });
  return reply(200, { completed: true });
});
