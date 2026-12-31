-- Development migration: verification evidence is separate from public listing media.
alter table public.lot_registrations drop constraint lot_registrations_verification_status_check;
alter table public.lot_registrations add constraint lot_registrations_verification_status_check check (verification_status in ('not_started','in_progress','pending','needs_info','verified'));
alter table public.lot_registrations add column verification_note text not null default '' check (char_length(verification_note) <= 4000);
alter table public.lot_registrations add column land_classification text check (land_classification in ('agricultural','commercial'));
alter table public.lot_registrations add column assigned_admin_id uuid references public.admin_memberships(user_id) on delete set null;
alter table public.public_listings add column is_verified boolean not null default false;
alter table public.public_listings add column land_classification text check (land_classification in ('agricultural','commercial'));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('verification-private','verification-private',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']);

create table public.verification_documents (
  listing_id uuid not null references public.lot_registrations(id) on delete cascade,
  kind text not null check(kind in ('government_id','title','tax_declaration','tax_clearance','survey_plan','classification_certificate','zoning_certificate')),
  id uuid not null unique,
  object_path text not null unique,
  original_name text not null check(char_length(trim(original_name)) between 1 and 255),
  content_type text not null check(content_type in ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes bigint not null check(size_bytes between 1 and 10485760),
  uploaded_at timestamptz not null default now(),
  primary key(listing_id,kind)
);
alter table public.verification_documents enable row level security;
revoke all on public.verification_documents from public,anon,authenticated;
grant select on public.verification_documents to authenticated;
create policy "Owners and admins read verification evidence" on public.verification_documents for select to authenticated
using (exists (select 1 from public.lot_registrations l where l.id=listing_id and (l.owner_id=(select auth.uid()) or exists(select 1 from public.admin_memberships a where a.user_id=(select auth.uid())))));

create policy "Owners upload verification evidence" on storage.objects for insert to authenticated
with check (bucket_id='verification-private' and (storage.foldername(name))[1]=(select auth.uid())::text and array_length(storage.foldername(name),1)=2
and exists(select 1 from public.lot_registrations l where l.id::text=(storage.foldername(name))[2] and l.owner_id=(select auth.uid()) and l.verification_status <> 'verified'));
create policy "Owners and admins read verification objects" on storage.objects for select to authenticated
using (bucket_id='verification-private' and (exists(select 1 from public.lot_registrations l where l.id::text=(storage.foldername(name))[2] and l.owner_id=(select auth.uid()) and (storage.foldername(name))[1]=l.owner_id::text)
or (exists(select 1 from public.admin_memberships a where a.user_id=(select auth.uid())) and exists(select 1 from public.verification_documents d where d.object_path=name))));
create policy "Owners clean unlinked verification uploads" on storage.objects for delete to authenticated
using (bucket_id='verification-private' and (storage.foldername(name))[1]=(select auth.uid())::text and not exists(select 1 from public.verification_documents d where d.object_path=name));

create function million_private.verification_complete(p_listing_id uuid) returns boolean language sql stable security definer set search_path='' as $$
  select not exists (
    select 1 from public.lot_registrations l cross join lateral unnest(
      array['government_id','tax_declaration','tax_clearance','survey_plan','classification_certificate','zoning_certificate']::text[]
      || case when l.claim_type='title' then array['title']::text[] else array[]::text[] end
    ) required(kind)
    where l.id=p_listing_id and not exists (
      select 1 from public.verification_documents d join storage.objects o on o.bucket_id='verification-private' and o.name=d.object_path
      where d.listing_id=l.id and d.kind=required.kind
    )
  ) and exists(select 1 from public.lot_registrations where id=p_listing_id)
$$;
revoke all on function million_private.verification_complete(uuid) from public,anon,authenticated;

create function million_private.save_verification_document(p_listing_id uuid,p_kind text,p_id uuid,p_original_name text,p_content_type text,p_size_bytes bigint) returns void
language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype; object_name text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into l from public.lot_registrations where id=p_listing_id for update;
  if not found or l.owner_id<>auth.uid() then raise exception 'Listing not found'; end if;
  if l.verification_status='verified' then raise exception 'Verified evidence is locked; contact an admin to request changes'; end if;
  if p_id is null or p_kind is null or p_kind not in ('government_id','title','tax_declaration','tax_clearance','survey_plan','classification_certificate','zoning_certificate')
    or p_original_name is null or char_length(trim(p_original_name)) not between 1 and 255
    or p_content_type is null or p_content_type not in ('image/jpeg','image/png','image/webp','application/pdf')
    or p_size_bytes is null or p_size_bytes not between 1 and 10485760 then raise exception 'Invalid verification document'; end if;
  object_name := l.owner_id::text || '/' || l.id::text || '/' || p_id::text;
  if not exists(select 1 from storage.objects o where o.bucket_id='verification-private' and o.name=object_name
      and o.metadata->>'mimetype'=p_content_type and o.metadata->>'size'=p_size_bytes::text)
    then raise exception 'Uploaded document could not be verified'; end if;
  insert into public.verification_documents(listing_id,kind,id,object_path,original_name,content_type,size_bytes)
  values (l.id,p_kind,p_id,object_name,trim(p_original_name),p_content_type,p_size_bytes)
  on conflict(listing_id,kind) do update set id=excluded.id,object_path=excluded.object_path,original_name=excluded.original_name,
    content_type=excluded.content_type,size_bytes=excluded.size_bytes,uploaded_at=now();
  update public.lot_registrations set verification_status=case when million_private.verification_complete(l.id) then 'pending' else 'in_progress' end where id=l.id;
end $$;

create function million_private.review_verification(p_listing_id uuid,p_action text,p_note text,p_classification text) returns void
language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null or not exists(select 1 from public.admin_memberships where user_id=auth.uid()) then raise exception 'Admin access required'; end if;
  if p_action is null or p_action not in ('approve','needs_info','revoke') or (p_classification is not null and p_classification not in ('agricultural','commercial'))
      or char_length(coalesce(p_note,''))>4000 then raise exception 'Invalid verification review'; end if;
  if p_action in ('needs_info','revoke') and trim(coalesce(p_note,''))='' then raise exception 'Enter a note for the owner'; end if;
  select * into l from public.lot_registrations where id=p_listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if p_action='approve' and (l.verification_status <> 'pending' or not million_private.verification_complete(l.id)) then raise exception 'Required documents must be uploaded before approval'; end if;
  if p_action='revoke' and l.verification_status <> 'verified' then raise exception 'This listing is not verified'; end if;
  update public.lot_registrations set verification_status=case when p_action='approve' then 'verified' else 'needs_info' end,
    verification_note=trim(coalesce(p_note,'')), land_classification=case when p_action='approve' then p_classification else null end where id=l.id;
  update public.public_listings set is_verified=(p_action='approve'), land_classification=case when p_action='approve' then p_classification else null end where listing_id=l.id;
end $$;

create function million_private.assign_lot_admin(p_listing_id uuid,p_admin_id uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not exists(select 1 from public.admin_memberships where user_id=auth.uid()) then raise exception 'Admin access required'; end if;
  if p_admin_id is not null and not exists(select 1 from public.admin_memberships where user_id=p_admin_id) then raise exception 'Assignee must be an admin'; end if;
  update public.lot_registrations set assigned_admin_id=p_admin_id where id=p_listing_id;
  if not found then raise exception 'Listing not found'; end if;
end $$;
create function million_private.list_lot_admins() returns table(user_id uuid,email text) language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not exists(select 1 from public.admin_memberships where user_id=auth.uid()) then raise exception 'Admin access required'; end if;
  return query select a.user_id,u.email::text from public.admin_memberships a join auth.users u on u.id=a.user_id order by u.email;
end $$;

create function million_private.snapshot_verification_status() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not exists(select 1 from public.lot_registrations l where l.id=new.listing_id and l.owner_id=auth.uid()) then raise exception 'Only owner can publish'; end if;
  update public.public_listings p set is_verified=(l.verification_status='verified'),
    land_classification=case when l.verification_status='verified' then l.land_classification else null end
  from public.lot_registrations l where p.listing_id=new.listing_id and l.id=p.listing_id;
  return new;
end $$;
revoke all on function million_private.snapshot_verification_status() from public,anon,authenticated;
create trigger snapshot_verification_status after insert on public.public_listings for each row execute function million_private.snapshot_verification_status();

revoke all on function million_private.save_verification_document(uuid,text,uuid,text,text,bigint), million_private.review_verification(uuid,text,text,text), million_private.assign_lot_admin(uuid,uuid), million_private.list_lot_admins() from public,anon,authenticated;
grant execute on function million_private.save_verification_document(uuid,text,uuid,text,text,bigint), million_private.review_verification(uuid,text,text,text), million_private.assign_lot_admin(uuid,uuid), million_private.list_lot_admins() to authenticated;
create function public.save_verification_document(p_listing_id uuid,p_kind text,p_id uuid,p_original_name text,p_content_type text,p_size_bytes bigint) returns void language sql security invoker set search_path='' as $$ select million_private.save_verification_document(p_listing_id,p_kind,p_id,p_original_name,p_content_type,p_size_bytes) $$;
create function public.review_verification(p_listing_id uuid,p_action text,p_note text,p_classification text) returns void language sql security invoker set search_path='' as $$ select million_private.review_verification(p_listing_id,p_action,p_note,p_classification) $$;
create function public.assign_lot_admin(p_listing_id uuid,p_admin_id uuid) returns void language sql security invoker set search_path='' as $$ select million_private.assign_lot_admin(p_listing_id,p_admin_id) $$;
create function public.list_lot_admins() returns table(user_id uuid,email text) language sql security invoker set search_path='' as $$ select * from million_private.list_lot_admins() $$;
revoke all on function public.save_verification_document(uuid,text,uuid,text,text,bigint), public.review_verification(uuid,text,text,text), public.assign_lot_admin(uuid,uuid), public.list_lot_admins() from public,anon,authenticated;
grant execute on function public.save_verification_document(uuid,text,uuid,text,text,bigint), public.review_verification(uuid,text,text,text), public.assign_lot_admin(uuid,uuid), public.list_lot_admins() to authenticated;
