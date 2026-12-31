-- Synthetic transactional test; no actual Storage files are removed.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
('11111111-1111-4111-8111-111111111111','authenticated','authenticated','delete-owner@example.invalid','',now(),now()),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','delete-admin@example.invalid','',now(),now()),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','delete-other@example.invalid','',now(),now());
insert into public.admin_memberships(user_id) values ('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select set_config('storage.operation','storage.object.upload',true);
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
insert into public.lot_registrations(id,full_name,mobile,relationship,town,barangay,area_sqm,claim_type,use_occupants,road,water,power,offers,consent_accepted) values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Owner','09000000000','owner','Town','Village',100,'unsure','None','Yes','Not sure','Not sure',array['lease'],true),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Owner','09000000000','owner','Town','Village',100,'title','None','Yes','Not sure','Not sure',array['sale'],true);
select public.submit_lot_for_review('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
select public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ready','','Test public lot','',array['town']);
do $$ begin
  begin perform public.begin_lot_deletion('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'); raise exception 'Admin deleted another owner listing';
  exception when raise_exception then if sqlerrm='Admin deleted another owner listing' then raise; end if; end;
end $$;
reset role;
-- Simulate a previously verified public lot; this test targets deletion, not verification.
update public.lot_registrations set verification_status='verified' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',(select revision from public.lot_reviews where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
insert into storage.objects(bucket_id,name,metadata) values
('lot-private','11111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc','{"mimetype":"image/jpeg","size":10}'),
('verification-private','11111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/dddddddd-dddd-4ddd-8ddd-dddddddddddd','{"mimetype":"application/pdf","size":10}');
insert into public.lot_files(id,listing_id,object_path,original_name,content_type,size_bytes) values
('cccccccc-cccc-4ccc-8ccc-cccccccccccc','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/cccccccc-cccc-4ccc-8ccc-cccccccccccc','view.jpg','image/jpeg',10);
select public.save_verification_document('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','government_id','dddddddd-dddd-4ddd-8ddd-dddddddddddd','id.pdf','application/pdf',10);
do $$ begin
 begin perform public.finish_lot_deletion('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); raise exception 'Deletion finished before confirmation';
 exception when raise_exception then if sqlerrm='Deletion finished before confirmation' then raise; end if; end;
end $$;
select public.begin_lot_deletion('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select public.begin_lot_deletion('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
do $$ begin
 if exists(select 1 from public.public_listings where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'Public lot was not hidden'; end if;
end $$;
select public.finish_lot_deletion('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
do $$ begin
 if exists(select 1 from public.lot_registrations where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'Lot row remains'; end if;
 if exists(select 1 from public.lot_reviews where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'Review remains'; end if;
end $$;
select public.begin_lot_deletion('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
do $$ begin
 begin perform public.finish_lot_deletion('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); raise exception 'Finished despite remaining storage objects';
 exception when raise_exception then if sqlerrm='Finished despite remaining storage objects' then raise; end if; end;
 begin perform public.submit_lot_for_review('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); raise exception 'Deleting lot could be updated';
 exception when raise_exception then if sqlerrm='Deleting lot could be updated' then raise; end if; end;
 begin insert into storage.objects(bucket_id,name,metadata) values ('lot-private','11111111-1111-4111-8111-111111111111/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','{"mimetype":"image/jpeg","size":10}');
   raise exception 'Upload succeeded during deletion';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
do $$ begin
 begin perform public.finish_lot_deletion('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'); raise exception 'Another user completed deletion';
 exception when raise_exception then if sqlerrm='Another user completed deletion' then raise; end if; end;
end $$;
rollback;
select 'Deletion authorization, hiding, cascade and file safeguards passed' as result;
