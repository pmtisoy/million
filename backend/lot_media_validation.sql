-- Development reference; apply as a reviewed CLI migration before production.
create function million_private.validate_lot_file() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l public.lot_registrations%rowtype; o storage.objects%rowtype;
begin
  if auth.uid() is null or new.owner_id <> auth.uid() then raise exception 'Owner access required'; end if;
  select * into l from public.lot_registrations where id = new.listing_id for update;
  if not found or l.owner_id <> auth.uid() or l.stage = 'public' then raise exception 'This lot cannot accept uploads'; end if;
  if (select count(*) from public.lot_files where listing_id = l.id) >= 100 then raise exception 'A lot can have up to 100 files'; end if;
  select * into o from storage.objects where bucket_id = 'lot-private' and name = new.object_path;
  if not found or o.metadata->>'mimetype' is distinct from new.content_type or o.metadata->>'size' is distinct from new.size_bytes::text
    then raise exception 'Uploaded file could not be verified'; end if;
  return new;
end $$;
revoke all on function million_private.validate_lot_file() from public, anon, authenticated;
create trigger validate_lot_file before insert on public.lot_files for each row execute function million_private.validate_lot_file();
