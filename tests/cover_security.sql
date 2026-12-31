-- Rolled-back synthetic rows exercise cover validation and snapshot publication.
begin;
insert into auth.users (id,aud,role,email,encrypted_password,created_at,updated_at) values
('11111111-1111-4111-8111-111111111111','authenticated','authenticated','cover-owner@example.invalid','',now(),now()),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','cover-admin@example.invalid','',now(),now());
insert into public.admin_memberships(user_id) values ('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select set_config('storage.operation','storage.object.upload',true);
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
insert into public.lot_registrations (id,full_name,mobile,relationship,town,barangay,area_sqm,claim_type,use_occupants,road,water,power,offers,consent_accepted)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Test','09000000000','owner','Test','Test',100,'unsure','None','Yes','Not sure','Not sure',array['lease'],true);
insert into storage.objects (bucket_id,name,metadata) values
('lot-private','11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','{"mimetype":"image/jpeg","size":10}'),
('lot-private','11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc','{"mimetype":"image/jpeg","size":10}');
insert into public.lot_files (id,listing_id,object_path,original_name,content_type,size_bytes) values
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','one.jpg','image/jpeg',10),
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/cccccccc-cccc-4ccc-8ccc-cccccccccccc','two.jpg','image/jpeg',10);
select public.submit_lot_for_review('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
do $$ begin
  begin perform public.update_lot_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','[{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","category":"scenic","selected":true,"is_cover":true},{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","category":"scenic","selected":true,"is_cover":true}]'); raise exception 'Multiple covers accepted';
  exception when raise_exception then if sqlerrm = 'Multiple covers accepted' then raise; end if; end;
  begin perform public.update_lot_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','[{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","category":"scenic","selected":false,"is_cover":true}]'); raise exception 'Private cover accepted';
  exception when raise_exception then if sqlerrm = 'Private cover accepted' then raise; end if; end;
end $$;
select public.update_lot_media('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','[{"id":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","category":"scenic","selected":true,"is_cover":false},{"id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","category":"scenic","selected":true,"is_cover":true}]');
select public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ready','','Test','',array['town']);
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',(select revision from public.lot_reviews where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
set local role anon;
do $$ begin
 if (select count(*) from public.public_listing_media where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and is_cover and file_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc') <> 1 then raise exception 'Cover was not published correctly'; end if;
end $$;
rollback;
select 'Cover validation and publishing passed' as result;
