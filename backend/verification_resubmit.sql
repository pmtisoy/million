-- Allow the owner to resubmit a complete checklist after an information request.
create function million_private.submit_verification(p_listing_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare l public.lot_registrations%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into l from public.lot_registrations where id=p_listing_id for update;
  if not found or l.owner_id<>auth.uid() then raise exception 'Listing not found'; end if;
  if l.verification_status='verified' then raise exception 'This listing is already verified'; end if;
  if not million_private.verification_complete(l.id) then raise exception 'Upload all required documents first'; end if;
  update public.lot_registrations set verification_status='pending' where id=l.id;
end $$;
revoke all on function million_private.submit_verification(uuid) from public,anon,authenticated;
grant execute on function million_private.submit_verification(uuid) to authenticated;
create function public.submit_verification(p_listing_id uuid) returns void language sql security invoker set search_path='' as $$ select million_private.submit_verification(p_listing_id) $$;
revoke all on function public.submit_verification(uuid) from public,anon,authenticated;
grant execute on function public.submit_verification(uuid) to authenticated;
