-- Development migration. Delete storage objects through the Storage API, not SQL.
alter table public.lot_registrations add column deletion_started_at timestamptz;

-- Serialize uploads against the start of deletion. Disallow new signed upload URLs:
-- a previously issued signed URL would otherwise bypass later RLS checks.
create function million_private.can_upload_to_lot(p_listing text, p_bucket text) returns boolean
language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null or p_bucket is null or p_bucket not in ('lot-private','verification-private') then return false; end if;
  select * into l from public.lot_registrations where id::text=p_listing for update;
  if not found or l.owner_id<>auth.uid() or l.deletion_started_at is not null then return false; end if;
  if p_bucket='lot-private' and l.stage='public' then return false; end if;
  if p_bucket='verification-private' and l.verification_status='verified' then return false; end if;
  return true;
end $$;
revoke all on function million_private.can_upload_to_lot(text,text) from public,anon,authenticated;
grant execute on function million_private.can_upload_to_lot(text,text) to authenticated;

drop policy "Owners can upload lot files" on storage.objects;
create policy "Owners can upload lot files" on storage.objects for insert to authenticated
with check (bucket_id='lot-private' and storage.allow_only_operation('object.upload')
  and (storage.foldername(name))[1]=(select auth.uid())::text and array_length(storage.foldername(name),1)=2
  and million_private.can_upload_to_lot((storage.foldername(name))[2],bucket_id));
drop policy "Owners upload verification evidence" on storage.objects;
create policy "Owners upload verification evidence" on storage.objects for insert to authenticated
with check (bucket_id='verification-private' and storage.allow_only_operation('object.upload')
  and (storage.foldername(name))[1]=(select auth.uid())::text and array_length(storage.foldername(name),1)=2
  and million_private.can_upload_to_lot((storage.foldername(name))[2],bucket_id));

-- Once the owner confirms deletion, permit them to remove registered and orphaned
-- files in that lot's exact folder in both private buckets.
create policy "Owners remove files for deleting lots" on storage.objects for delete to authenticated
using (bucket_id in ('lot-private','verification-private') and (storage.foldername(name))[1]=(select auth.uid())::text
  and array_length(storage.foldername(name),1)=2 and exists (
    select 1 from public.lot_registrations l where l.id::text=(storage.foldername(name))[2]
      and l.owner_id=(select auth.uid()) and l.deletion_started_at is not null));

create function million_private.guard_deleting_lot() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.deletion_started_at is not null then raise exception 'This lot is being deleted'; end if;
  return new;
end $$;
revoke all on function million_private.guard_deleting_lot() from public,anon,authenticated;
create trigger guard_deleting_lot before update on public.lot_registrations for each row execute function million_private.guard_deleting_lot();

create function million_private.guard_deleting_lot_child() returns trigger language plpgsql security definer set search_path='' as $$
declare deletion_time timestamptz;
begin
  select deletion_started_at into deletion_time from public.lot_registrations where id=new.listing_id for update;
  if not found or deletion_time is not null then raise exception 'This lot is being deleted'; end if;
  return new;
end $$;
revoke all on function million_private.guard_deleting_lot_child() from public,anon,authenticated;
create trigger guard_deleting_lot_review before insert or update on public.lot_reviews for each row execute function million_private.guard_deleting_lot_child();
create trigger guard_deleting_lot_file before insert or update on public.lot_files for each row execute function million_private.guard_deleting_lot_child();
create trigger guard_deleting_lot_document before insert or update on public.verification_documents for each row execute function million_private.guard_deleting_lot_child();
create trigger guard_deleting_lot_selection before insert or update on public.lot_review_media for each row execute function million_private.guard_deleting_lot_child();
create trigger guard_deleting_public_listing before insert or update on public.public_listings for each row execute function million_private.guard_deleting_lot_child();
create trigger guard_deleting_public_media before insert or update on public.public_listing_media for each row execute function million_private.guard_deleting_lot_child();

create function million_private.begin_lot_deletion(p_listing_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into l from public.lot_registrations where id=p_listing_id for update;
  if not found or l.owner_id<>auth.uid() then raise exception 'Listing not found'; end if;
  if l.deletion_started_at is null then
    update public.lot_registrations set deletion_started_at=now() where id=l.id;
    delete from public.public_listings where listing_id=l.id;
  end if;
end $$;
create function million_private.finish_lot_deletion(p_listing_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into l from public.lot_registrations where id=p_listing_id for update;
  if not found or l.owner_id<>auth.uid() then raise exception 'Listing not found'; end if;
  if l.deletion_started_at is null then raise exception 'Start deletion first'; end if;
  if exists(select 1 from storage.objects o where o.bucket_id in ('lot-private','verification-private')
      and o.name like l.owner_id::text || '/' || l.id::text || '/%') then
    raise exception 'Files remain; retry deletion';
  end if;
  delete from public.lot_registrations where id=l.id;
end $$;
revoke all on function million_private.begin_lot_deletion(uuid),million_private.finish_lot_deletion(uuid) from public,anon,authenticated;
grant execute on function million_private.begin_lot_deletion(uuid),million_private.finish_lot_deletion(uuid) to authenticated;
create function public.begin_lot_deletion(p_listing_id uuid) returns void language sql security invoker set search_path='' as $$ select million_private.begin_lot_deletion(p_listing_id) $$;
create function public.finish_lot_deletion(p_listing_id uuid) returns void language sql security invoker set search_path='' as $$ select million_private.finish_lot_deletion(p_listing_id) $$;
revoke all on function public.begin_lot_deletion(uuid),public.finish_lot_deletion(uuid) from public,anon,authenticated;
grant execute on function public.begin_lot_deletion(uuid),public.finish_lot_deletion(uuid) to authenticated;
