-- Protect review from evidence changes and allow classification independent of publication.
alter table public.lot_registrations add column verification_revision bigint not null default 0;
create function million_private.bump_verification_revision() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.verification_status is distinct from old.verification_status or new.verification_note is distinct from old.verification_note
    or new.land_classification is distinct from old.land_classification then new.verification_revision := old.verification_revision + 1; end if;
  return new;
end $$;
revoke all on function million_private.bump_verification_revision() from public,anon,authenticated;
create trigger bump_verification_revision before update on public.lot_registrations for each row execute function million_private.bump_verification_revision();
-- Even replacing a file while the status remains pending must invalidate an admin's view.
create function million_private.bump_document_revision() returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.lot_registrations set verification_revision=verification_revision+1 where id=new.listing_id;
  return new;
end $$;
revoke all on function million_private.bump_document_revision() from public,anon,authenticated;
create trigger bump_document_revision after insert or update on public.verification_documents for each row execute function million_private.bump_document_revision();

drop function public.review_verification(uuid,text,text,text);
drop function million_private.review_verification(uuid,text,text,text);
create function million_private.review_verification(p_listing_id uuid,p_action text,p_note text,p_classification text,p_revision bigint) returns void
language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null or not exists(select 1 from public.admin_memberships where user_id=auth.uid()) then raise exception 'Admin access required'; end if;
  if p_action is null or p_action not in ('approve','needs_info','revoke') or (p_classification is not null and p_classification not in ('agricultural','commercial'))
      or char_length(coalesce(p_note,''))>4000 then raise exception 'Invalid verification review'; end if;
  if p_action in ('needs_info','revoke') and trim(coalesce(p_note,''))='' then raise exception 'Enter a note for the owner'; end if;
  select * into l from public.lot_registrations where id=p_listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if p_revision is null or p_revision<>l.verification_revision then raise exception 'Verification documents or review changed. Refresh and review again.'; end if;
  if p_action='approve' and (l.verification_status <> 'pending' or not million_private.verification_complete(l.id)) then raise exception 'Required documents must be uploaded before approval'; end if;
  if p_action='revoke' and l.verification_status <> 'verified' then raise exception 'This listing is not verified'; end if;
  update public.lot_registrations set verification_status=case when p_action='approve' then 'verified' else 'needs_info' end,
    verification_note=trim(coalesce(p_note,'')), land_classification=p_classification where id=l.id;
  update public.public_listings set is_verified=(p_action='approve'), land_classification=case when p_action='approve' then p_classification else null end where listing_id=l.id;
end $$;
revoke all on function million_private.review_verification(uuid,text,text,text,bigint) from public,anon,authenticated;
grant execute on function million_private.review_verification(uuid,text,text,text,bigint) to authenticated;
create function public.review_verification(p_listing_id uuid,p_action text,p_note text,p_classification text,p_revision bigint) returns void language sql security invoker set search_path='' as $$ select million_private.review_verification(p_listing_id,p_action,p_note,p_classification,p_revision) $$;
revoke all on function public.review_verification(uuid,text,text,text,bigint) from public,anon,authenticated;
grant execute on function public.review_verification(uuid,text,text,text,bigint) to authenticated;

create function million_private.classify_lot(p_listing_id uuid,p_classification text,p_revision bigint) returns void language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null or not exists(select 1 from public.admin_memberships where user_id=auth.uid()) then raise exception 'Admin access required'; end if;
  if p_classification is not null and p_classification not in ('agricultural','commercial') then raise exception 'Invalid classification'; end if;
  select * into l from public.lot_registrations where id=p_listing_id for update;
  if not found then raise exception 'Listing not found'; end if;
  if p_revision is null or p_revision<>l.verification_revision then raise exception 'Verification changed. Refresh and review again.'; end if;
  update public.lot_registrations set land_classification=p_classification where id=l.id;
  update public.public_listings set land_classification=case when l.verification_status='verified' then p_classification else null end where listing_id=l.id;
end $$;
revoke all on function million_private.classify_lot(uuid,text,bigint) from public,anon,authenticated;
grant execute on function million_private.classify_lot(uuid,text,bigint) to authenticated;
create function public.classify_lot(p_listing_id uuid,p_classification text,p_revision bigint) returns void language sql security invoker set search_path='' as $$ select million_private.classify_lot(p_listing_id,p_classification,p_revision) $$;
revoke all on function public.classify_lot(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.classify_lot(uuid,text,bigint) to authenticated;
