-- QR check-in is a front-desk operation, not a general action for every organization user.
CREATE OR REPLACE FUNCTION public.consume_member_qr(p_token_hash text,p_branch_id uuid,p_staff_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_qr public.qr_credentials%rowtype;
  v_event_id uuid;
  v_org uuid;
  v_capacity integer;
  v_inside integer;
  v_last_event text;
  v_last_branch_id uuid;
  v_next_event text;
  v_member_status text;
BEGIN
  IF coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' THEN RAISE EXCEPTION 'SERVICE_ONLY' USING errcode='42501'; END IF;
  SELECT * INTO v_qr FROM public.qr_credentials WHERE token_hash=p_token_hash AND expires_at>now() AND used_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'QR_EXPIRED_OR_ALREADY_USED' USING errcode='22023'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_users ou
    WHERE ou.user_id=p_staff_user_id AND ou.organization_id=v_qr.organization_id
      AND ou.status='active' AND ou.role IN ('owner','manager','branch_manager','receptionist')
  ) THEN RAISE EXCEPTION 'STAFF_REQUIRED' USING errcode='42501'; END IF;
  SELECT b.organization_id,b.capacity INTO v_org,v_capacity FROM public.branches b WHERE b.id=p_branch_id AND b.is_active;
  IF v_org IS DISTINCT FROM v_qr.organization_id THEN RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING errcode='42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_branch_access uba JOIN public.organization_users ou ON ou.id=uba.organization_user_id
    WHERE ou.user_id=p_staff_user_id AND ou.organization_id=v_qr.organization_id AND ou.status='active' AND uba.branch_id=p_branch_id
  ) AND NOT EXISTS (
    SELECT 1 FROM public.organization_users ou WHERE ou.user_id=p_staff_user_id AND ou.organization_id=v_qr.organization_id
      AND ou.status='active' AND ou.role IN ('owner','manager')
  ) THEN RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING errcode='42501'; END IF;
  SELECT m.status INTO v_member_status FROM public.members m WHERE m.id=v_qr.member_id AND m.organization_id=v_qr.organization_id;
  IF v_member_status IS NULL THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND' USING errcode='P0002'; END IF;
  SELECT a.event_type,a.branch_id INTO v_last_event,v_last_branch_id FROM public.attendance_events a
  WHERE a.member_id=v_qr.member_id AND a.event_type IN ('check_in','check_out')
  ORDER BY a.occurred_at DESC,a.created_at DESC LIMIT 1;
  IF v_last_event='check_in' THEN
    IF v_last_branch_id IS DISTINCT FROM p_branch_id THEN RAISE EXCEPTION 'MEMBER_CHECKED_IN_AT_ANOTHER_BRANCH' USING errcode='23505'; END IF;
    v_next_event:='check_out';
  ELSE
    IF v_member_status<>'active' THEN RAISE EXCEPTION 'MEMBER_NOT_ACTIVE' USING errcode='42501'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.memberships ms WHERE ms.member_id=v_qr.member_id AND ms.status='active' AND ms.starts_at<=now() AND ms.ends_at>=now()) THEN
      RAISE EXCEPTION 'ACTIVE_MEMBERSHIP_REQUIRED' USING errcode='42501';
    END IF;
    SELECT count(*)::integer INTO v_inside FROM (
      SELECT DISTINCT ON (a.member_id) a.member_id,a.event_type FROM public.attendance_events a
      WHERE a.branch_id=p_branch_id AND a.event_type IN ('check_in','check_out')
      ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC
    ) latest WHERE latest.event_type='check_in';
    IF v_capacity IS NOT NULL AND v_inside>=v_capacity THEN RAISE EXCEPTION 'BRANCH_CAPACITY_REACHED' USING errcode='23514'; END IF;
    v_next_event:='check_in';
  END IF;
  UPDATE public.qr_credentials SET used_at=clock_timestamp() WHERE token_hash=p_token_hash AND used_at IS NULL;
  INSERT INTO public.attendance_events(organization_id,branch_id,member_id,event_type,source,recorded_by,idempotency_key)
  VALUES(v_qr.organization_id,p_branch_id,v_qr.member_id,v_next_event,'gymos_qr',p_staff_user_id,p_token_hash)
  RETURNING id INTO v_event_id;
  SELECT count(*)::integer INTO v_inside FROM (
    SELECT DISTINCT ON (a.member_id) a.member_id,a.event_type FROM public.attendance_events a
    WHERE a.branch_id=p_branch_id AND a.event_type IN ('check_in','check_out')
    ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC
  ) latest WHERE latest.event_type='check_in';
  INSERT INTO public.occupancy_snapshots(organization_id,branch_id,inside_count,capacity) VALUES(v_qr.organization_id,p_branch_id,v_inside,v_capacity);
  INSERT INTO public.audit_logs(organization_id,branch_id,actor_user_id,action,entity_type,entity_id)
  VALUES(v_qr.organization_id,p_branch_id,p_staff_user_id,CASE WHEN v_next_event='check_in' THEN 'attendance.check_in' ELSE 'attendance.check_out' END,'attendance_events',v_event_id);
  RETURN v_event_id;
END;
$function$;
