-- Development migration: the cover must also be an approved public photo.
alter table public.lot_review_media add column is_cover boolean not null default false;
alter table public.public_listing_media add column is_cover boolean not null default false;
create unique index lot_review_one_cover on public.lot_review_media (listing_id) where is_cover;
create unique index public_listing_one_cover on public.public_listing_media (listing_id) where is_cover;

create or replace function million_private.update_lot_media(p_listing_id uuid, p_items jsonb) returns void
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
  if (select count(*) from jsonb_to_recordset(p_items) x(id uuid, category text, selected boolean, is_cover boolean) where coalesce(x.is_cover,false)) > 1 then raise exception 'Choose at most one cover photo'; end if;
  for item in select * from jsonb_to_recordset(p_items) x(id uuid, category text, selected boolean, is_cover boolean) loop
    if item.id is null or item.category is null or item.category not in ('unclassified','document','scenic','other') or item.selected is null
      then raise exception 'Invalid media selection'; end if;
    if not exists (select 1 from public.lot_files f where f.id = item.id and f.listing_id = l.id)
      then raise exception 'File does not belong to this listing'; end if;
    if coalesce(item.is_cover,false) and not item.selected then raise exception 'The cover must be selected for public display'; end if;
    if item.selected and (item.category not in ('scenic','other') or not exists (
      select 1 from public.lot_files f join storage.objects o on o.bucket_id = 'lot-private' and o.name = f.object_path
      where f.id = item.id and f.content_type in ('image/jpeg','image/png','image/webp')
    )) then raise exception 'Only photos tagged Scenic views or Others may be selected for public display'; end if;
    update public.lot_files set category = item.category where id = item.id and listing_id = l.id;
  end loop;
  delete from public.lot_review_media where listing_id = l.id;
  insert into public.lot_review_media (listing_id,file_id,is_cover)
    select l.id,x.id,coalesce(x.is_cover,false) from jsonb_to_recordset(p_items) x(id uuid, category text, selected boolean, is_cover boolean) where x.selected;
  insert into public.lot_reviews (listing_id) values (l.id)
  on conflict (listing_id) do update set review_status = 'draft', revision = public.lot_reviews.revision + 1, updated_at = now();
end $$;

create or replace function million_private.snapshot_public_media() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.lot_registrations l where l.id = new.listing_id and l.owner_id = auth.uid())
    then raise exception 'Only the owner may publish'; end if;
  if exists (select 1 from public.lot_review_media m join public.lot_files f on f.id = m.file_id
    where m.listing_id = new.listing_id and (f.listing_id <> m.listing_id or f.category not in ('scenic','other') or f.content_type not in ('image/jpeg','image/png','image/webp')
      or not exists (select 1 from storage.objects o where o.bucket_id = 'lot-private' and o.name = f.object_path)))
    then raise exception 'The selected media are not approved photos'; end if;
  insert into public.public_listing_media (listing_id,file_id,is_cover)
    select m.listing_id,m.file_id,m.is_cover from public.lot_review_media m where m.listing_id = new.listing_id;
  return new;
end $$;
