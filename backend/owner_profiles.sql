-- Reference for the owner_profiles migration applied to the development project.
-- Use the Supabase CLI to create and manage a migration before any production deployment.
create table public.owner_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_]{3,30}$'),
  full_name text check (char_length(full_name) <= 150),
  mobile_number text check (char_length(mobile_number) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index owner_profiles_username_unique on public.owner_profiles (lower(username));
alter table public.owner_profiles enable row level security;
revoke all on public.owner_profiles from anon, authenticated;
grant select, insert, update on public.owner_profiles to authenticated;
create policy "Owners can read their profile" on public.owner_profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "Owners can create their profile" on public.owner_profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Owners can update their profile" on public.owner_profiles for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
