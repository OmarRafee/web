-- Allow an account with a staff role and a direct member link to open its member workspace.
CREATE OR REPLACE FUNCTION public.claim_approved_member_account()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_session_id uuid := nullif((SELECT auth.jwt()->>'session_id'),'')::uuid;
  v_request public.member_account_requests%rowtype;
  v_phone text;
  v_member_status text;
  v_existing_user uuid;
  v_existing_member uuid;
  v_existing_org uuid;
  v_link_count integer := 0;
BEGIN
  IF v_user_id IS NULL OR v_session_id IS NULL THEN
    RAISE EXCEPTION 'AUTH_SESSION_REQUIRED' USING errcode='42501';
  END IF;
  SELECT count(*)::integer INTO v_link_count
  FROM public.member_user_links l
  WHERE l.user_id=v_user_id AND l.revoked_at IS NULL;
  IF v_link_count>1 THEN
    RAISE EXCEPTION 'MULTIPLE_ACTIVE_MEMBER_LINKS' USING errcode='23505';
  END IF;
  SELECT l.member_id,l.organization_id INTO v_existing_member,v_existing_org
  FROM public.member_user_links l
  WHERE l.user_id=v_user_id AND l.revoked_at IS NULL LIMIT 1;
  IF v_existing_member IS NOT NULL THEN
    SELECT m.status INTO v_member_status FROM public.members m
    WHERE m.organization_id=v_existing_org AND m.id=v_existing_member;
    IF v_member_status IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'MEMBER_RECORD_NOT_ACTIVE' USING errcode='42501';
    END IF;
    UPDATE public.member_user_links SET active_session_id=v_session_id,verified_at=now()
    WHERE organization_id=v_existing_org AND member_id=v_existing_member
      AND user_id=v_user_id AND revoked_at IS NULL;
    RETURN v_existing_member;
  END IF;
  SELECT regexp_replace(coalesce(u.phone,''),'[^0-9]','','g')
    INTO v_phone FROM auth.users u WHERE u.id=v_user_id;
  SELECT * INTO v_request FROM public.member_account_requests r
  WHERE r.user_id=v_user_id ORDER BY r.created_at DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_REQUEST_NOT_FOUND' USING errcode='P0002'; END IF;
  IF v_request.status='pending' THEN RAISE EXCEPTION 'ACCOUNT_PENDING_APPROVAL' USING errcode='P0001'; END IF;
  IF v_request.status<>'approved' OR v_request.member_id IS NULL THEN
    RAISE EXCEPTION 'ACCOUNT_REQUEST_NOT_APPROVED' USING errcode='42501';
  END IF;
  IF v_phone<>v_request.phone_normalized THEN RAISE EXCEPTION 'PHONE_DOES_NOT_MATCH_REQUEST' USING errcode='42501'; END IF;
  SELECT m.status INTO v_member_status FROM public.members m
  WHERE m.organization_id=v_request.organization_id AND m.id=v_request.member_id;
  IF v_member_status IS DISTINCT FROM 'active' THEN RAISE EXCEPTION 'MEMBER_RECORD_NOT_ACTIVE' USING errcode='42501'; END IF;
  SELECT l.user_id INTO v_existing_user FROM public.member_user_links l
  WHERE l.organization_id=v_request.organization_id AND l.member_id=v_request.member_id
    AND l.revoked_at IS NULL LIMIT 1;
  IF v_existing_user IS NOT NULL AND v_existing_user<>v_user_id THEN
    RAISE EXCEPTION 'MEMBER_ALREADY_LINKED_TO_ANOTHER_ACCOUNT' USING errcode='23505';
  END IF;
  SELECT l.member_id INTO v_existing_member FROM public.member_user_links l
  WHERE l.organization_id=v_request.organization_id AND l.user_id=v_user_id
    AND l.revoked_at IS NULL LIMIT 1;
  IF v_existing_member IS NOT NULL AND v_existing_member<>v_request.member_id THEN
    RAISE EXCEPTION 'ACCOUNT_ALREADY_LINKED_TO_ANOTHER_MEMBER' USING errcode='23505';
  END IF;
  IF v_existing_user=v_user_id THEN
    UPDATE public.member_user_links SET active_session_id=v_session_id,verified_at=now(),link_method='staff_verified'
    WHERE organization_id=v_request.organization_id AND member_id=v_request.member_id
      AND user_id=v_user_id AND revoked_at IS NULL;
  ELSE
    INSERT INTO public.member_user_links(organization_id,member_id,user_id,active_session_id,verified_at,link_method)
    VALUES(v_request.organization_id,v_request.member_id,v_user_id,v_session_id,now(),'staff_verified');
  END IF;
  RETURN v_request.member_id;
END;
$function$;