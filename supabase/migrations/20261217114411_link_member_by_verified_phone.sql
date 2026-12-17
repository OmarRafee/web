-- Link a verified Supabase phone account to the one matching active GymOS member.
-- No client-supplied member ID is accepted: the phone comes only from auth.users after SMS verification.

create or replace function public.link_member_by_verified_phone()
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_phone text;
  v_phone_normalized text;
  v_phone_confirmed_at timestamptz;
  v_session_id uuid;
  v_member_id uuid;
  v_match_count integer;
  v_existing_user_id uuid;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select u.phone, u.phone_confirmed_at
    into v_phone, v_phone_confirmed_at
  from auth.users u
  where u.id = v_user_id;

  if v_phone is null or v_phone_confirmed_at is null then
    raise exception 'PHONE_NOT_VERIFIED' using errcode = '42501';
  end if;

  v_phone_normalized := regexp_replace(v_phone, '[^0-9]', '', 'g');
  v_session_id := nullif((select auth.jwt()) ->> 'session_id', '')::uuid;

  if v_phone_normalized is null or length(v_phone_normalized) < 8 or v_session_id is null then
    raise exception 'VERIFIED_PHONE_OR_SESSION_REQUIRED' using errcode = '42501';
  end if;

  select count(*)::integer into v_match_count
  from public.members m
  where m.phone_normalized = v_phone_normalized and m.status = 'active';

  if v_match_count = 0 then
    raise exception 'NO_ACTIVE_MEMBER_FOR_PHONE' using errcode = 'P0002';
  end if;
  if v_match_count > 1 then
    raise exception 'PHONE_MATCHES_MULTIPLE_GYMS' using errcode = '23505';
  end if;

  select m.id into v_member_id
  from public.members m
  where m.phone_normalized = v_phone_normalized and m.status = 'active'
  limit 1;

  if exists (
    select 1 from public.member_user_links l
    where l.user_id = v_user_id and l.revoked_at is null and l.member_id <> v_member_id
  ) then
    raise exception 'ACCOUNT_ALREADY_LINKED_TO_ANOTHER_MEMBER' using errcode = '23505';
  end if;

  select l.user_id into v_existing_user_id
  from public.member_user_links l
  where l.member_id = v_member_id and l.revoked_at is null
  for update;

  if v_existing_user_id is not null and v_existing_user_id <> v_user_id then
    raise exception 'MEMBER_ALREADY_LINKED_TO_ANOTHER_ACCOUNT' using errcode = '23505';
  end if;

  if v_existing_user_id = v_user_id then
    update public.member_user_links
    set active_session_id = v_session_id
    where member_id = v_member_id and user_id = v_user_id and revoked_at is null;
  else
    insert into public.member_user_links (
      organization_id, member_id, user_id, link_method, active_session_id
    )
    select m.organization_id, m.id, v_user_id, 'verified_phone_otp', v_session_id
    from public.members m where m.id = v_member_id;
  end if;

  return v_member_id;
end;
$function$;

revoke all on function public.link_member_by_verified_phone() from public;
revoke all on function public.link_member_by_verified_phone() from anon;
grant execute on function public.link_member_by_verified_phone() to authenticated;

comment on function public.link_member_by_verified_phone() is
  'Links the authenticated user to exactly one active member whose normalized phone matches the user verified by Supabase SMS OTP; updates the active session for single-session access.';
