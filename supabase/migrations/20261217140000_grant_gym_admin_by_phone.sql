create or replace function public.grant_gym_admin_by_phone(p_organization_id uuid, p_phone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid;
  v_phone text := regexp_replace(trim(coalesce(p_phone, '')), '[[:space:]()\-]', '', 'g');
begin
  if (select auth.uid()) is null
     or not private.has_org_role(p_organization_id, array['owner']) then
    raise exception 'OWNER_REQUIRED' using errcode = '42501';
  end if;
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  select u.id into v_user_id
  from auth.users u
  where u.phone = v_phone
    and u.phone_confirmed_at is not null
  limit 1;
  if v_user_id is null then
    raise exception 'ACCOUNT_NOT_FOUND' using errcode = 'P0002';
  end if;
  insert into public.organization_users as existing_admin
    (organization_id, user_id, role, status, invited_by, joined_at)
  values
    (p_organization_id, v_user_id, 'owner', 'active', (select auth.uid()), now())
  on conflict (organization_id, user_id) do update
    set role = 'owner',
        status = 'active',
        invited_by = (select auth.uid()),
        joined_at = coalesce(existing_admin.joined_at, now());
  return v_user_id;
end;
$function$;

revoke all on function public.grant_gym_admin_by_phone(uuid, text) from public;
grant execute on function public.grant_gym_admin_by_phone(uuid, text) to authenticated;
