-- Enforce one member record per email address and phone number within each gym.
-- Email is compared case-insensitively. Phone is compared after removing punctuation.
-- For predictable matching, enter phone numbers in international E.164 format (+countrycode...).

alter table public.members
  add column if not exists email_normalized text generated always as (nullif(lower(btrim(email)), '')) stored,
  add column if not exists phone_normalized text generated always as (nullif(regexp_replace(phone, '[^0-9]', '', 'g'), '')) stored;

create unique index if not exists members_org_email_normalized_unique
  on public.members (organization_id, email_normalized)
  where email_normalized is not null;

create unique index if not exists members_org_phone_normalized_unique
  on public.members (organization_id, phone_normalized)
  where phone_normalized is not null;

comment on column public.members.phone is
  'Member phone in international E.164 format (for example +2010...). Verified OTP is required before account linking.';

-- Permit links created only after Supabase confirms ownership of an email or phone OTP.
alter table public.member_user_links
  drop constraint if exists member_user_links_link_method_check;

alter table public.member_user_links
  add constraint member_user_links_link_method_check
  check (link_method = any (array[
    'one_time_code',
    'staff_verified',
    'verified_email_otp',
    'verified_phone_otp',
    'verified_email_and_phone'
  ]));

alter table public.members
  add constraint members_phone_e164_check
  check (phone is null or phone ~ '^\+[1-9][0-9]{7,14});
);
