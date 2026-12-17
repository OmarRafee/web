-- GymOS finance and personal training operations.
-- Applied to Supabase project igzrdlxxwcrpsvphqyiw.

create table if not exists public.personal_training_sessions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null,
  member_id uuid not null,
  trainer_id uuid not null,
  scheduled_at timestamptz not null,
  duration_minutes integer not null default 60 check (duration_minutes between 15 and 240),
  price_minor bigint not null default 0 check (price_minor >= 0),
  currency char(3) not null default 'EGP',
  status text not null default 'booked' check (status in ('booked','completed','cancelled','no_show')),
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pt_sessions_org_branch_fk foreign key (organization_id, branch_id) references public.branches(organization_id,id),
  constraint pt_sessions_org_member_fk foreign key (organization_id, member_id) references public.members(organization_id,id),
  constraint pt_sessions_org_trainer_fk foreign key (organization_id, trainer_id) references public.trainers(organization_id,id)
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null,
  member_id uuid not null,
  membership_id uuid,
  personal_training_session_id uuid references public.personal_training_sessions(id),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'EGP',
  payment_method text not null check (payment_method in ('cash','card','instapay','bank_transfer','other')),
  status text not null default 'paid' check (status in ('paid','pending','refunded','void')),
  external_reference text,
  notes text,
  received_at timestamptz not null default now(),
  received_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint payments_org_branch_fk foreign key (organization_id, branch_id) references public.branches(organization_id,id),
  constraint payments_org_member_fk foreign key (organization_id, member_id) references public.members(organization_id,id),
  constraint payments_org_membership_fk foreign key (organization_id, membership_id) references public.memberships(organization_id,id)
);


alter table public.payments enable row level security;
alter table public.personal_training_sessions enable row level security;

create index if not exists payments_org_branch_received_idx on public.payments(organization_id, branch_id, received_at desc);
create index if not exists payments_org_member_idx on public.payments(organization_id, member_id, received_at desc);
create index if not exists pt_sessions_org_branch_schedule_idx on public.personal_training_sessions(organization_id, branch_id, scheduled_at);
create index if not exists pt_sessions_org_trainer_schedule_idx on public.personal_training_sessions(organization_id, trainer_id, scheduled_at);

create policy "finance staff read payments" on public.payments for select to authenticated
using (private.can_access_branch(organization_id, branch_id, array['owner','manager','branch_manager','receptionist','accountant']));
create policy "permitted staff record payments" on public.payments for insert to authenticated
with check (private.can_access_branch(organization_id, branch_id, array['owner','manager','branch_manager','receptionist','accountant']) and (received_by is null or received_by = auth.uid()));
create policy "managers and accountants update payments" on public.payments for update to authenticated
using (private.can_access_branch(organization_id, branch_id, array['owner','manager','accountant']))
with check (private.can_access_branch(organization_id, branch_id, array['owner','manager','accountant']));

create policy "staff and members read PT sessions" on public.personal_training_sessions for select to authenticated
using (private.can_access_branch(organization_id, branch_id, array['owner','manager','branch_manager','receptionist','trainer']) or private.is_linked_member(organization_id, member_id));
create policy "permitted staff create PT sessions" on public.personal_training_sessions for insert to authenticated
with check (private.can_access_branch(organization_id, branch_id, array['owner','manager','branch_manager','receptionist','trainer']) and (created_by is null or created_by = auth.uid()));
create policy "permitted staff update PT sessions" on public.personal_training_sessions for update to authenticated
using (private.can_access_branch(organization_id, branch_id, array['owner','manager','branch_manager','receptionist','trainer']))
with check (private.can_access_branch(organization_id, branch_id, array['owner','manager','branch_manager','receptionist','trainer']));

grant select, insert, update on public.payments to authenticated;
grant select, insert, update on public.personal_training_sessions to authenticated;
