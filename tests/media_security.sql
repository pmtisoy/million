-- Transactional security checks; no test records remain afterwards.
begin;
insert into auth.users (id,aud,role,email,encrypted_password,created_at,updated_at) values
('11111111-1111-4111-8111-111111111111','authenticated','authenticated','media-owner@example.invalid','',now(),now()),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','media-other@example.invalid','',now(),now()),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','synthetic-admin@example.invalid','',now(),now());
insert into public.admin_memberships(user_id) values ('33333333-3333-4333-8333-333333333333');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
insert into public.lot_registrations (id,full_name,mobile,relationship,town,barangay,area_sqm,claim_type,use_occupants,road,water,power,offers,consent_accepted)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Test Owner','09000000000','owner','Test','Test',100,'unsure','None','Yes','Not sure','Not sure',array['lease'],true);
do $$ begin
  begin
    insert into public.lot_files (id,listing_id,object_path,original_name,content_type,size_bytes)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','missing.jpg','image/jpeg',10);
    raise exception 'Unuploaded file was registered';
  exception when raise_exception then if sqlerrm = 'Unuploaded file was registered' then raise; end if; end;
  begin perform public.update_lot_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','[]'::jsonb); raise exception 'Owner could classify files';
  exception when raise_exception then if sqlerrm = 'Owner could classify files' then raise; end if; end;
end $$;
select public.submit_lot_for_review('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
select public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ready','','Test','',array['town']);
select public.update_lot_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','[]'::jsonb);
do $$ begin
  if not exists (select 1 from public.lot_reviews where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and review_status='draft' and revision=2)
    then raise exception 'Changing photo selection did not invalidate approval'; end if;
  begin perform public.update_lot_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','[{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","category":"document","selected":true}]'::jsonb);
    raise exception 'Unowned or missing document was selected';
  exception when raise_exception then if sqlerrm = 'Unowned or missing document was selected' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
do $$ begin
  begin perform public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1); raise exception 'Published after media change without approval';
  exception when raise_exception then if sqlerrm = 'Published after media change without approval' then raise; end if; end;
  begin insert into public.public_listing_media (listing_id,file_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    raise exception 'Owner bypassed publication';
  exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
  begin perform count(*) from public.lot_files; raise exception 'Anonymous access to private file records';
  exception when insufficient_privilege then null; end;
  if exists (select 1 from storage.objects where bucket_id='lot-private') then raise exception 'Anonymous access to private storage'; end if;
end $$;
rollback;
select 'media privacy, authorization, and approval invalidation passed' as result;
