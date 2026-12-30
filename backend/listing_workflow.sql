-- Development schema reference. Convert to a reviewed CLI migration before production.
alter table public.lot_registrations drop constraint lot_registrations_stage_check;
alter table public.lot_registrations add constraint lot_registrations_stage_check
  check (stage in ('registration', 'pending_review', 'public'));

create table public.lot_reviews (
  listing_id uuid primary key references public.lot_registrations(id) on delete cascade,
  review_status text not null default 'draft' check (review_status in ('draft', 'needs_info', 'ready')),
  feedback text not null default '' check (char_length(feedback) <= 4000),
  owner_reply text not null default '' check (char_length(owner_reply) <= 4000),
  public_title text not null default '' check (char_length(public_title) <= 160),
  public_description text not null default '' check (char_length(public_description) <= 4000),
  selected_fields text[] not null default '{}'::text[] check (
    selected_fields <@ array['town','barangay','area_sqm','use_occupants','road','water','power','offers']::text[]
    and array_position(selected_fields, null) is null
  ),
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.lot_reviews enable row level security;
revoke all on public.lot_reviews from public, anon, authenticated;
grant select on public.lot_reviews to authenticated;
create policy "Owners and admins can view reviews" on public.lot_reviews for select to authenticated
  using (exists (select 1 from public.lot_registrations l where l.id = listing_id and
    (l.owner_id = (select auth.uid()) or exists (select 1 from public.admin_memberships a where a.user_id = (select auth.uid())))));

create table public.public_listings (
  listing_id uuid primary key references public.lot_registrations(id) on delete cascade,
  title text not null,
  description text not null,
  fields jsonb not null,
  published_at timestamptz not null default now()
);
alter table public.public_listings enable row level security;
revoke all on public.public_listings from public, anon, authenticated;
grant select on public.public_listings to anon, authenticated;
create policy "Published listings are public" on public.public_listings for select to anon, authenticated using (true);

create schema if not exists million_private;
revoke all on schema million_private from public, anon, authenticated;
grant usage on schema million_private to authenticated;

create function million_private.submit_lot_for_review(p_listing_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into l from public.lot_registrations where id = p_listing_id for update;
  if not found or l.owner_id <> auth.uid() then raise exception 'Listing not found'; end if;
  if l.stage <> 'registration' then raise exception 'This listing is not in registration'; end if;
  update public.lot_registrations set stage = 'pending_review' where id = l.id;
end $$;

create function million_private.moderate_lot(p_listing_id uuid, p_status text, p_feedback text,
  p_title text, p_description text, p_fields text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_memberships a where a.user_id = auth.uid())
    then raise exception 'Admin access required'; end if;
  if p_status is null or p_status not in ('draft','needs_info','ready') then raise exception 'Invalid review status'; end if;
  if p_fields is null or array_position(p_fields, null) is not null or not
    (p_fields <@ array['town','barangay','area_sqm','use_occupants','road','water','power','offers']::text[])
    then raise exception 'Invalid public fields'; end if;
  if char_length(coalesce(p_feedback,'')) > 4000 or char_length(coalesce(p_title,'')) > 160 or char_length(coalesce(p_description,'')) > 4000
    then raise exception 'Text is too long'; end if;
  if p_status = 'needs_info' and trim(coalesce(p_feedback,'')) = '' then raise exception 'Enter the information needed'; end if;
  if p_status = 'ready' and trim(coalesce(p_title,'')) = '' then raise exception 'Enter a public title'; end if;
  select * into l from public.lot_registrations where id = p_listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if l.stage = 'public' then raise exception 'The owner must unpublish this listing before it can be changed'; end if;
  if p_status = 'ready' and l.stage <> 'pending_review' then raise exception 'The owner must first submit the listing for review'; end if;
  insert into public.lot_reviews (listing_id, review_status, feedback, public_title, public_description, selected_fields)
    values (l.id, p_status, trim(coalesce(p_feedback,'')), trim(coalesce(p_title,'')), trim(coalesce(p_description,'')), p_fields)
  on conflict (listing_id) do update set review_status = excluded.review_status, feedback = excluded.feedback,
    public_title = excluded.public_title, public_description = excluded.public_description, selected_fields = excluded.selected_fields,
    revision = public.lot_reviews.revision + 1, updated_at = now();
end $$;

create function million_private.reply_to_review(p_listing_id uuid, p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lot_registrations%rowtype; r public.lot_reviews%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if trim(coalesce(p_reply,'')) = '' or char_length(p_reply) > 4000 then raise exception 'Enter a response of up to 4000 characters'; end if;
  select * into l from public.lot_registrations where id = p_listing_id for update;
  if not found or l.owner_id <> auth.uid() then raise exception 'Listing not found'; end if;
  if l.stage = 'public' then raise exception 'This listing is public'; end if;
  select * into r from public.lot_reviews where listing_id = l.id for update;
  if not found or r.review_status <> 'needs_info' then raise exception 'There is no open request for information'; end if;
  update public.lot_reviews set owner_reply = trim(p_reply), review_status = 'draft', revision = revision + 1, updated_at = now() where listing_id = l.id;
end $$;

-- Publication copies only fields selected by the admin into a separate public table.
create function million_private.publish_lot(p_listing_id uuid, p_revision bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lot_registrations%rowtype; r public.lot_reviews%rowtype; visible jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into l from public.lot_registrations where id = p_listing_id for update;
  if not found or l.owner_id <> auth.uid() then raise exception 'Listing not found'; end if;
  if l.stage <> 'pending_review' then raise exception 'Listing is not ready to publish'; end if;
  select * into r from public.lot_reviews where listing_id = l.id for update;
  if not found or r.review_status <> 'ready' then raise exception 'Moderator approval is required'; end if;
  if p_revision is null or r.revision <> p_revision then raise exception 'The preview changed; refresh and review it again'; end if;
  if 'town' = any(r.selected_fields) then visible := visible || jsonb_build_object('town',l.town); end if;
  if 'barangay' = any(r.selected_fields) then visible := visible || jsonb_build_object('barangay',l.barangay); end if;
  if 'area_sqm' = any(r.selected_fields) then visible := visible || jsonb_build_object('area_sqm',l.area_sqm); end if;
  if 'use_occupants' = any(r.selected_fields) then visible := visible || jsonb_build_object('use_occupants',l.use_occupants); end if;
  if 'road' = any(r.selected_fields) then visible := visible || jsonb_build_object('road',l.road); end if;
  if 'water' = any(r.selected_fields) then visible := visible || jsonb_build_object('water',l.water); end if;
  if 'power' = any(r.selected_fields) then visible := visible || jsonb_build_object('power',l.power); end if;
  if 'offers' = any(r.selected_fields) then visible := visible || jsonb_build_object('offers',l.offers); end if;
  insert into public.public_listings (listing_id,title,description,fields) values (l.id,r.public_title,r.public_description,visible);
  update public.lot_registrations set stage = 'public' where id = l.id;
end $$;

create function million_private.unpublish_lot(p_listing_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into l from public.lot_registrations where id = p_listing_id for update;
  if not found or l.owner_id <> auth.uid() then raise exception 'Listing not found'; end if;
  if l.stage <> 'public' then raise exception 'Listing is not public'; end if;
  delete from public.public_listings where listing_id = l.id;
  update public.lot_reviews set review_status = 'draft', revision = revision + 1, updated_at = now() where listing_id = l.id;
  update public.lot_registrations set stage = 'pending_review' where id = l.id;
end $$;

revoke all on all functions in schema million_private from public, anon, authenticated;
grant execute on all functions in schema million_private to authenticated;

create function public.submit_lot_for_review(p_listing_id uuid) returns void language sql security invoker set search_path = '' as $$ select million_private.submit_lot_for_review(p_listing_id) $$;
create function public.moderate_lot(p_listing_id uuid, p_status text, p_feedback text, p_title text, p_description text, p_fields text[]) returns void language sql security invoker set search_path = '' as $$ select million_private.moderate_lot(p_listing_id,p_status,p_feedback,p_title,p_description,p_fields) $$;
create function public.reply_to_review(p_listing_id uuid, p_reply text) returns void language sql security invoker set search_path = '' as $$ select million_private.reply_to_review(p_listing_id,p_reply) $$;
create function public.publish_lot(p_listing_id uuid, p_revision bigint) returns void language sql security invoker set search_path = '' as $$ select million_private.publish_lot(p_listing_id,p_revision) $$;
create function public.unpublish_lot(p_listing_id uuid) returns void language sql security invoker set search_path = '' as $$ select million_private.unpublish_lot(p_listing_id) $$;
revoke all on function public.submit_lot_for_review(uuid), public.moderate_lot(uuid,text,text,text,text,text[]), public.reply_to_review(uuid,text), public.publish_lot(uuid,bigint), public.unpublish_lot(uuid) from public, anon, authenticated;
grant execute on function public.submit_lot_for_review(uuid), public.moderate_lot(uuid,text,text,text,text,text[]), public.reply_to_review(uuid,text), public.publish_lot(uuid,bigint), public.unpublish_lot(uuid) to authenticated;
