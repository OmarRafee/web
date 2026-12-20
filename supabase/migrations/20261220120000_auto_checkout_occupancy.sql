-- Automatically check members out after 90 minutes and keep occupancy current.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

ALTER TABLE public.member_account_requests
  ADD COLUMN IF NOT EXISTS first_name text,
  ADD COLUMN IF NOT EXISTS last_name text;

ALTER TABLE public.attendance_events
  DROP CONSTRAINT IF EXISTS attendance_events_source_check;
ALTER TABLE public.attendance_events
  ADD CONSTRAINT attendance_events_source_check
  CHECK (source = ANY (ARRAY['gymos_qr','nfc','barcode','turnstile','access_system','staff_manual','import','auto_timeout']::text[]));

CREATE OR REPLACE FUNCTION public.expire_stale_checkins()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_expired_count integer := 0;
  v_branch_ids uuid[] := ARRAY[]::uuid[];
  v_event_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  WITH latest_events AS (
    SELECT DISTINCT ON (a.member_id)
      a.member_id,a.organization_id,a.branch_id,a.id,a.occurred_at,a.event_type
    FROM public.attendance_events a
    WHERE a.event_type IN ('check_in','check_out')
    ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC,a.id DESC
  ),
  expired_checkins AS (
    SELECT * FROM latest_events
    WHERE event_type='check_in'
      AND occurred_at <= clock_timestamp()-interval '90 minutes'
  ),
  inserted AS (
    INSERT INTO public.attendance_events(
      organization_id,branch_id,member_id,event_type,occurred_at,source,
      recorded_by,reason,idempotency_key,metadata
    )
    SELECT e.organization_id,e.branch_id,e.member_id,'check_out',clock_timestamp(),'auto_timeout',
      NULL,'Automatic check-out after 90 minutes','auto-checkout:'||e.id::text,
      jsonb_build_object('trigger','90_minute_timeout','check_in_event_id',e.id)
    FROM expired_checkins e
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id,organization_id,branch_id
  )
  SELECT count(*)::integer,coalesce(array_agg(DISTINCT branch_id),ARRAY[]::uuid[]),coalesce(array_agg(id),ARRAY[]::uuid[])
    INTO v_expired_count,v_branch_ids,v_event_ids
  FROM inserted;

  IF v_expired_count>0 THEN
    INSERT INTO public.audit_logs(organization_id,branch_id,actor_user_id,action,entity_type,entity_id,reason)
    SELECT a.organization_id,a.branch_id,NULL,'attendance.auto_check_out','attendance_events',a.id,
      'Automatically checked out 90 minutes after check-in'
    FROM public.attendance_events a WHERE a.id=ANY(v_event_ids);

    INSERT INTO public.occupancy_snapshots(organization_id,branch_id,inside_count,capacity)
    SELECT b.organization_id,b.id,current_inside.inside_count,b.capacity
    FROM public.branches b
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS inside_count
      FROM (
        SELECT DISTINCT ON (a.member_id) a.member_id,a.event_type
        FROM public.attendance_events a
        WHERE a.branch_id=b.id AND a.event_type IN ('check_in','check_out')
        ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC,a.id DESC
      ) latest
      WHERE latest.event_type='check_in'
    ) current_inside
    WHERE b.id=ANY(v_branch_ids);
  END IF;
  RETURN v_expired_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_stale_checkins() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_checkins() TO service_role;

-- Keep existing manual and QR check-in RPCs on the same expiry implementation.
CREATE OR REPLACE FUNCTION private.auto_checkout_expired_attendance()
RETURNS integer
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT public.expire_stale_checkins();
$function$;
REVOKE ALL ON FUNCTION private.auto_checkout_expired_attendance() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.get_branch_occupancy(p_branch_id uuid)
RETURNS TABLE(inside_count integer,capacity integer,refreshed_at timestamptz)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_org_id uuid;
  v_capacity integer;
BEGIN
  SELECT b.organization_id,b.capacity INTO v_org_id,v_capacity
  FROM public.branches b WHERE b.id=p_branch_id AND b.is_active;
  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'BRANCH_NOT_FOUND' USING errcode='22023';
  END IF;
  IF NOT (
    private.can_access_branch(v_org_id,p_branch_id,NULL)
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id=v_org_id AND m.home_branch_id=p_branch_id
        AND private.is_linked_member(m.organization_id,m.id)
    )
  ) THEN
    RAISE EXCEPTION 'BRANCH_ACCESS_REQUIRED' USING errcode='42501';
  END IF;
  -- Only a caller already authorized for this branch can trigger expiry work.
  PERFORM public.expire_stale_checkins();
  RETURN QUERY
  WITH latest_events AS (
    SELECT DISTINCT ON (a.member_id) a.member_id,a.event_type
    FROM public.attendance_events a
    WHERE a.branch_id=p_branch_id AND a.event_type IN ('check_in','check_out')
    ORDER BY a.member_id,a.occurred_at DESC,a.created_at DESC,a.id DESC
  )
  SELECT count(*) FILTER (WHERE event_type='check_in')::integer,v_capacity,clock_timestamp()
  FROM latest_events;
END;
$function$;

DO $block$
DECLARE v_job_id bigint;
BEGIN
  FOR v_job_id IN SELECT jobid FROM cron.job WHERE jobname IN ('gymos-auto-checkout-every-minute','gymos-auto-checkout-90-minutes') LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;
  PERFORM cron.schedule('gymos-auto-checkout-90-minutes','* * * * *','select public.expire_stale_checkins();');
END;
$block$;
