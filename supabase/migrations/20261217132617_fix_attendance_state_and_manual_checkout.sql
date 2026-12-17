-- Keep occupancy based on the latest check-in/check-out event per member.
-- Add a staff check-out RPC and prevent duplicate check-ins across branches.
CREATE OR REPLACE FUNCTION public.get_branch_occupancy(p_branch_id uuid)
RETURNS TABLE(inside_count integer, capacity integer, refreshed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_org_id uuid; v_capacity integer;
BEGIN
  SELECT b.organization_id,b.capacity INTO v_org_id,v_capacity
  FROM public.branches b WHERE b.id=p_branch_id AND b.is_active;
  IF v_org_id IS NULL THEN RAISE EXCEPTION 'BRANCH_NOT_FOUND' USING errcode='22023'; END IF;
  IF NOT (
    private.can_access_branch(v_org_id,p_branch_id,NULL)
    OR EXISTS (SELECT 1 FROM public.members m WHERE m.organization_id=v_org_id AND m.home_branch_id=p_branch_id AND private.is_linked_member(m.organization_id,m.id))
  ) THEN RAISE EXCEPTION 'BRANCH_ACCESS_REQUIRED' USING errcode='42501'; END IF;
  RETURN QUERY
  WITH latest_events AS (
    SELECT DISTINCT ON (a.member_id) a.member_id,a.event_type
    FROM public.attendance_events a
    WHERE a.branch_id=p_branch_id AND a.event_type IN ('check_in','check_out')
    ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC
  )
  SELECT count(*) FILTER (WHERE event_type='check_in')::integer,v_capacity,now()
  FROM latest_events;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_manual_check_in(p_member_id uuid,p_branch_id uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_org_id uuid; v_capacity integer; v_inside integer; v_last_event text; v_last_branch_id uuid; v_event_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING errcode='42501'; END IF;
  SELECT b.organization_id,b.capacity INTO v_org_id,v_capacity FROM public.branches b WHERE b.id=p_branch_id AND b.is_active;
  IF v_org_id IS NULL OR NOT private.can_access_branch(v_org_id,p_branch_id,ARRAY['owner','manager','branch_manager','receptionist']) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING errcode='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.members m WHERE m.id=p_member_id AND m.organization_id=v_org_id AND m.home_branch_id=p_branch_id AND m.status='active') THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND_OR_INACTIVE' USING errcode='P0002';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.memberships ms WHERE ms.member_id=p_member_id AND ms.organization_id=v_org_id AND ms.status='active' AND ms.starts_at<=now() AND ms.ends_at>=now()) THEN
    RAISE EXCEPTION 'ACTIVE_MEMBERSHIP_REQUIRED' USING errcode='42501';
  END IF;
  SELECT a.event_type,a.branch_id INTO v_last_event,v_last_branch_id
  FROM public.attendance_events a WHERE a.member_id=p_member_id AND a.event_type IN ('check_in','check_out')
  ORDER BY a.occurred_at DESC,a.created_at DESC LIMIT 1;
  IF v_last_event='check_in' THEN
    IF v_last_branch_id IS DISTINCT FROM p_branch_id THEN RAISE EXCEPTION 'MEMBER_CHECKED_IN_AT_ANOTHER_BRANCH' USING errcode='23505'; END IF;
    RAISE EXCEPTION 'MEMBER_ALREADY_CHECKED_IN' USING errcode='23505';
  END IF;
  SELECT count(*)::integer INTO v_inside FROM (
    SELECT DISTINCT ON (a.member_id) a.member_id,a.event_type FROM public.attendance_events a
    WHERE a.branch_id=p_branch_id AND a.event_type IN ('check_in','check_out')
    ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC
  ) latest WHERE latest.event_type='check_in';
  IF v_capacity IS NOT NULL AND v_inside>=v_capacity THEN RAISE EXCEPTION 'BRANCH_CAPACITY_REACHED' USING errcode='23514'; END IF;
  INSERT INTO public.attendance_events(organization_id,branch_id,member_id,event_type,source,recorded_by,reason,idempotency_key)
  VALUES(v_org_id,p_branch_id,p_member_id,'check_in','staff_manual',(SELECT auth.uid()),nullif(trim(coalesce(p_reason,'')),''),'manual:'||gen_random_uuid()::text)
  RETURNING id INTO v_event_id;
  INSERT INTO public.occupancy_snapshots(organization_id,branch_id,inside_count,capacity) VALUES(v_org_id,p_branch_id,v_inside+1,v_capacity);
  INSERT INTO public.audit_logs(organization_id,branch_id,actor_user_id,action,entity_type,entity_id,reason)
  VALUES(v_org_id,p_branch_id,(SELECT auth.uid()),'attendance.manual_check_in','attendance_events',v_event_id,p_reason);
  RETURN v_event_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_manual_check_out(p_member_id uuid,p_branch_id uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_org_id uuid; v_capacity integer; v_inside integer; v_last_event text; v_last_branch_id uuid; v_event_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING errcode='42501'; END IF;
  SELECT b.organization_id,b.capacity INTO v_org_id,v_capacity FROM public.branches b WHERE b.id=p_branch_id AND b.is_active;
  IF v_org_id IS NULL OR NOT private.can_access_branch(v_org_id,p_branch_id,ARRAY['owner','manager','branch_manager','receptionist']) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_DENIED' USING errcode='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.members m WHERE m.id=p_member_id AND m.organization_id=v_org_id AND m.home_branch_id=p_branch_id) THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND' USING errcode='P0002';
  END IF;
  SELECT a.event_type,a.branch_id INTO v_last_event,v_last_branch_id
  FROM public.attendance_events a WHERE a.member_id=p_member_id AND a.event_type IN ('check_in','check_out')
  ORDER BY a.occurred_at DESC,a.created_at DESC LIMIT 1;
  IF v_last_event IS DISTINCT FROM 'check_in' THEN RAISE EXCEPTION 'MEMBER_NOT_CHECKED_IN' USING errcode='23505'; END IF;
  IF v_last_branch_id IS DISTINCT FROM p_branch_id THEN RAISE EXCEPTION 'MEMBER_CHECKED_IN_AT_ANOTHER_BRANCH' USING errcode='23505'; END IF;
  INSERT INTO public.attendance_events(organization_id,branch_id,member_id,event_type,source,recorded_by,reason,idempotency_key)
  VALUES(v_org_id,p_branch_id,p_member_id,'check_out','staff_manual',(SELECT auth.uid()),nullif(trim(coalesce(p_reason,'')),''),'manual:'||gen_random_uuid()::text)
  RETURNING id INTO v_event_id;
  SELECT count(*)::integer INTO v_inside FROM (
    SELECT DISTINCT ON (a.member_id) a.member_id,a.event_type FROM public.attendance_events a
    WHERE a.branch_id=p_branch_id AND a.event_type IN ('check_in','check_out')
    ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC
  ) latest WHERE latest.event_type='check_in';
  INSERT INTO public.occupancy_snapshots(organization_id,branch_id,inside_count,capacity) VALUES(v_org_id,p_branch_id,v_inside,v_capacity);
  INSERT INTO public.audit_logs(organization_id,branch_id,actor_user_id,action,entity_type,entity_id,reason)
  VALUES(v_org_id,p_branch_id,(SELECT auth.uid()),'attendance.manual_check_out','attendance_events',v_event_id,p_reason);
  RETURN v_event_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_manual_check_out(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.record_manual_check_out(uuid,uuid,text) TO authenticated;
