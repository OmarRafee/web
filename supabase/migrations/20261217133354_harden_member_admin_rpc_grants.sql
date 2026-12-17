REVOKE ALL ON FUNCTION public.claim_approved_member_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_approved_member_account() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.grant_gym_admin_by_phone(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_gym_admin_by_phone(uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.consume_member_qr(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_member_qr(text, uuid, uuid) TO service_role;
