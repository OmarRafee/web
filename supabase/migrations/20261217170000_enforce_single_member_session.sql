-- Restrict each linked member account to one active authenticated session.
alter table public.member_user_links
  add column if not exists active_session_id uuid;

with latest_sessions as (
  select distinct on (user_id) user_id, id
  from auth.sessions
  order by user_id, created_at desc
)
update public.member_user_links l
set active_session_id = s.id
from latest_sessions s
where l.user_id = s.user_id
  and l.revoked_at is null
  and l.active_session_id is null;

create or replace function private.is_linked_member(p_org_id uuid, p_member_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1 from public.member_user_links l
    where l.organization_id = p_org_id
      and l.member_id = p_member_id
      and l.user_id = (select auth.uid())
      and l.revoked_at is null
      and l.active_session_id = ((select auth.jwt()) ->> 'session_id')::uuid
  );
$function$;

create or replace function private.is_linked_user_of_org(p_org_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1 from public.member_user_links l
    where l.organization_id = p_org_id
      and l.user_id = (select auth.uid())
      and l.revoked_at is null
      and l.active_session_id = ((select auth.jwt()) ->> 'session_id')::uuid
  );
$function$;

drop policy if exists "users read their member link" on public.member_user_links;
create policy "users read their current member link"
on public.member_user_links for select to authenticated
using (
  (user_id = (select auth.uid())
   and active_session_id = (((select auth.jwt()) ->> 'session_id')::uuid))
  or private.has_org_role(organization_id, array['owner','manager','branch_manager','receptionist'])
);

comment on column public.member_user_links.active_session_id is
  'Only this authenticated session can access the linked member data. A new OTP login replaces the active session.';
