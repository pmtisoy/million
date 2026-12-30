-- Reference for the migration applied to the development project only.
-- Create and review a Supabase CLI migration before deploying to another project.
create table public.admin_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_memberships enable row level security;
revoke all on public.admin_memberships from public, anon, authenticated;
grant select on public.admin_memberships to authenticated;
create policy "Admins can check their own membership"
  on public.admin_memberships for select to authenticated
  using ((select auth.uid()) = user_id);
