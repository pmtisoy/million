-- Reference for the development migration. Review and create a CLI migration
-- before applying this schema to a different Supabase project.
create table public.lot_registrations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 1 and 150),
  mobile text not null check (char_length(trim(mobile)) between 1 and 40),
  relationship text not null check (relationship in ('owner', 'co-owner', 'heir', 'representative')),
  town text not null check (char_length(trim(town)) between 1 and 120),
  barangay text not null check (char_length(trim(barangay)) between 1 and 120),
  area_sqm numeric not null check (area_sqm > 0 and area_sqm <= 1000000000),
  claim_type text not null check (claim_type in ('title', 'tax-declaration', 'unsure')),
  use_occupants text not null check (char_length(trim(use_occupants)) between 1 and 4000),
  road text not null check (road in ('Yes', 'No', 'Not sure')),
  water text not null check (water in ('Available', 'Not available', 'Not sure')),
  power text not null check (power in ('Available', 'Not available', 'Not sure')),
  offers text[] not null check (cardinality(offers) > 0 and offers <@ array['lease','partnership','sale']::text[]),
  map_pin text check (char_length(map_pin) <= 2000),
  known_issues text check (char_length(known_issues) <= 4000),
  consent_accepted boolean not null check (consent_accepted = true),
  consent_version text not null default 'registration-v1',
  consent_given_at timestamptz not null default now(),
  stage text not null default 'registration' check (stage = 'registration'),
  verification_status text not null default 'not_started' check (verification_status = 'not_started'),
  created_at timestamptz not null default now()
);
create index lot_registrations_owner_created_idx on public.lot_registrations (owner_id, created_at desc);
alter table public.lot_registrations enable row level security;
revoke all on public.lot_registrations from public, anon, authenticated;
grant select on public.lot_registrations to authenticated;
grant insert (id, full_name, mobile, relationship, town, barangay, area_sqm, claim_type,
  use_occupants, road, water, power, offers, map_pin, known_issues, consent_accepted)
  on public.lot_registrations to authenticated;
create policy "Owners can create registrations" on public.lot_registrations
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Owners can view their registrations" on public.lot_registrations
  for select to authenticated using ((select auth.uid()) = owner_id);
create policy "Admins can review registrations" on public.lot_registrations
  for select to authenticated using (exists (
    select 1 from public.admin_memberships where user_id = (select auth.uid())
  ));
