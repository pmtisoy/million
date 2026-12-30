-- Development reference; create and review a CLI migration before production.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lot-private', 'lot-private', false, 10485760,
        array['image/jpeg','image/png','image/webp','application/pdf']);

create table public.lot_files (
  id uuid primary key,
  listing_id uuid not null references public.lot_registrations(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  object_path text not null unique,
  original_name text not null check (char_length(trim(original_name)) between 1 and 255),
  content_type text not null check (content_type in ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  category text not null default 'unclassified' check (category in ('unclassified','document','scenic','other')),
  created_at timestamptz not null default now(),
  check (object_path = owner_id::text || '/' || listing_id::text || '/' || id::text)
);
create index lot_files_listing_idx on public.lot_files (listing_id, created_at);
alter table public.lot_files enable row level security;
revoke all on public.lot_files from public, anon, authenticated;
grant select on public.lot_files to authenticated;
grant insert (id,listing_id,object_path,original_name,content_type,size_bytes) on public.lot_files to authenticated;
create policy "Owners and admins can read lot files" on public.lot_files for select to authenticated
  using (owner_id = (select auth.uid()) or exists (select 1 from public.admin_memberships a where a.user_id = (select auth.uid())));
create policy "Owners can register uploaded files" on public.lot_files for insert to authenticated
  with check (owner_id = (select auth.uid()) and exists (
    select 1 from public.lot_registrations l where l.id = listing_id and l.owner_id = (select auth.uid()) and l.stage <> 'public'
  ));

create policy "Owners can upload lot files" on storage.objects for insert to authenticated
  with check (bucket_id = 'lot-private' and (storage.foldername(name))[1] = (select auth.uid())::text
    and array_length(storage.foldername(name), 1) = 2
    and exists (select 1 from public.lot_registrations l where l.id::text = (storage.foldername(name))[2]
      and l.owner_id = (select auth.uid()) and l.stage <> 'public'));
create policy "Owners and admins can read lot objects" on storage.objects for select to authenticated
  using (bucket_id = 'lot-private' and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and exists (
      select 1 from public.lot_registrations l where l.id::text = (storage.foldername(name))[2] and l.owner_id = (select auth.uid())
    )) or (exists (select 1 from public.admin_memberships a where a.user_id = (select auth.uid()))
      and exists (select 1 from public.lot_files f where f.object_path = name))));
create policy "Owners can clean up unregistered uploads" on storage.objects for delete to authenticated
  using (bucket_id = 'lot-private' and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (select 1 from public.lot_files f where f.object_path = name));

create table public.lot_review_media (
  listing_id uuid not null references public.lot_registrations(id) on delete cascade,
  file_id uuid not null references public.lot_files(id) on delete cascade,
  primary key (listing_id,file_id)
);
alter table public.lot_review_media enable row level security;
revoke all on public.lot_review_media from public, anon, authenticated;
grant select on public.lot_review_media to authenticated;
create policy "Owners and admins can read selected media" on public.lot_review_media for select to authenticated
  using (exists (select 1 from public.lot_registrations l where l.id = listing_id and
    (l.owner_id = (select auth.uid()) or exists (select 1 from public.admin_memberships a where a.user_id = (select auth.uid())))));

create table public.public_listing_media (
  listing_id uuid not null references public.public_listings(listing_id) on delete cascade,
  file_id uuid not null references public.lot_files(id) on delete cascade,
  primary key (listing_id,file_id), unique(file_id)
);
alter table public.public_listing_media enable row level security;
revoke all on public.public_listing_media from public, anon, authenticated;
grant select on public.public_listing_media to anon, authenticated;
create policy "Published photo references are public" on public.public_listing_media for select to anon, authenticated using (true);

create function million_private.update_lot_media(p_listing_id uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.lot_registrations%rowtype; item record; total integer; distinct_total integer;
begin
  if auth.uid() is null or not exists (select 1 from public.admin_memberships a where a.user_id = auth.uid())
    then raise exception 'Admin access required'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 100
    then raise exception 'Invalid media list'; end if;
  select * into l from public.lot_registrations where id = p_listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if l.stage = 'public' then raise exception 'The owner must unpublish before media can be changed'; end if;
  select count(*), count(distinct x.id) into total, distinct_total from jsonb_to_recordset(p_items) x(id uuid, category text, selected boolean);
  if total <> distinct_total then raise exception 'Duplicate or missing media ID'; end if;
  for item in select * from jsonb_to_recordset(p_items) x(id uuid, category text, selected boolean) loop
    if item.id is null or item.category is null or item.category not in ('unclassified','document','scenic','other') or item.selected is null
      then raise exception 'Invalid media selection'; end if;
    if not exists (select 1 from public.lot_files f where f.id = item.id and f.listing_id = l.id)
      then raise exception 'File does not belong to this listing'; end if;
    if item.selected and (item.category not in ('scenic','other') or not exists (
      select 1 from public.lot_files f join storage.objects o on o.bucket_id = 'lot-private' and o.name = f.object_path
      where f.id = item.id and f.content_type in ('image/jpeg','image/png','image/webp')
    )) then raise exception 'Only photos tagged Scenic views or Others may be selected for public display'; end if;
    update public.lot_files set category = item.category where id = item.id and listing_id = l.id;
  end loop;
  delete from public.lot_review_media where listing_id = l.id;
  insert into public.lot_review_media (listing_id,file_id)
    select l.id,x.id from jsonb_to_recordset(p_items) x(id uuid, category text, selected boolean) where x.selected;
  insert into public.lot_reviews (listing_id) values (l.id)
  on conflict (listing_id) do update set review_status = 'draft', revision = public.lot_reviews.revision + 1, updated_at = now();
end $$;
revoke all on function million_private.update_lot_media(uuid,jsonb) from public, anon, authenticated;
grant execute on function million_private.update_lot_media(uuid,jsonb) to authenticated;
create function public.update_lot_media(p_listing_id uuid, p_items jsonb) returns void language sql security invoker set search_path = '' as $$ select million_private.update_lot_media(p_listing_id,p_items) $$;
revoke all on function public.update_lot_media(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.update_lot_media(uuid,jsonb) to authenticated;

create function million_private.snapshot_public_media() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.lot_registrations l where l.id = new.listing_id and l.owner_id = auth.uid())
    then raise exception 'Only the owner may publish'; end if;
  if exists (select 1 from public.lot_review_media m join public.lot_files f on f.id = m.file_id
    where m.listing_id = new.listing_id and (f.listing_id <> m.listing_id or f.category not in ('scenic','other') or f.content_type not in ('image/jpeg','image/png','image/webp')
      or not exists (select 1 from storage.objects o where o.bucket_id = 'lot-private' and o.name = f.object_path)))
    then raise exception 'The selected media are not approved photos'; end if;
  insert into public.public_listing_media (listing_id,file_id)
    select m.listing_id,m.file_id from public.lot_review_media m where m.listing_id = new.listing_id;
  return new;
end $$;
revoke all on function million_private.snapshot_public_media() from public, anon, authenticated;
create trigger snapshot_public_media after insert on public.public_listings for each row execute function million_private.snapshot_public_media();
