-- Transactional verification and privacy test: synthetic metadata only, rolled back.
begin;
insert into auth.users(id,aud,role,email,encrypted_password,created_at,updated_at) values
('11111111-1111-4111-8111-111111111111','authenticated','authenticated','verification-owner@example.invalid','',now(),now()),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','verification-admin@example.invalid','',now(),now()),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','verification-other@example.invalid','',now(),now());
insert into public.admin_memberships(user_id) values ('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select set_config('storage.operation','storage.object.upload',true);
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
insert into public.lot_registrations(id,full_name,mobile,relationship,town,barangay,area_sqm,claim_type,use_occupants,road,water,power,offers,consent_accepted) values
('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Test Owner','09000000000','owner','Town','Village',100,'title','None','Yes','Not sure','Not sure',array['lease'],true),
('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','Test Owner','09000000000','owner','Town','Village',100,'unsure','None','Yes','Not sure','Not sure',array['sale'],true);
select public.submit_lot_for_review('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select public.submit_lot_for_review('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
select public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ready','','Public Test','',array['town']);
select public.moderate_lot('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','ready','','Private Test','',array['offers']);
select public.assign_lot_admin('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','22222222-2222-4222-8222-222222222222');
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',(select revision from public.lot_reviews where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
do $$ declare listing uuid; k text; file_id uuid; object_name text; begin
  foreach listing in array array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid] loop
    foreach k in array array['government_id','tax_declaration','tax_clearance','survey_plan','classification_certificate','zoning_certificate'] loop
      file_id:=gen_random_uuid(); object_name:=auth.uid()::text||'/'||listing::text||'/'||file_id::text;
      insert into storage.objects(bucket_id,name,metadata) values ('verification-private',object_name,'{"mimetype":"application/pdf","size":10}');
      perform public.save_verification_document(listing,k,file_id,'sample.pdf','application/pdf',10);
    end loop;
  end loop;
  if (select verification_status from public.lot_registrations where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') <> 'in_progress' then raise exception 'Title was not required'; end if;
  if (select verification_status from public.lot_registrations where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 'pending' then raise exception 'Non-titled lot did not reach pending'; end if;
  begin perform public.review_verification('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','approve','','commercial',(select verification_revision from public.lot_registrations where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')); raise exception 'Owner approved verification';
    exception when raise_exception then if sqlerrm='Owner approved verification' then raise; end if; end;
  begin perform public.assign_lot_admin('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222'); raise exception 'Owner assigned admin';
    exception when raise_exception then if sqlerrm='Owner assigned admin' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
do $$ begin
 if exists(select 1 from public.verification_documents) then raise exception 'Other user can see private evidence'; end if;
 if exists(select 1 from storage.objects where bucket_id='verification-private') then raise exception 'Other user can see verification objects'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
do $$ begin
 begin perform public.review_verification('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','approve','','agricultural',(select verification_revision from public.lot_registrations where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')); raise exception 'Titled lot approved without title';
   exception when raise_exception then if sqlerrm='Titled lot approved without title' then raise; end if; end;
end $$;
select public.review_verification('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','needs_info','Please clarify the certificate.',null,(select verification_revision from public.lot_registrations where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'));
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select public.submit_verification('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
select public.classify_lot('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','commercial',(select verification_revision from public.lot_registrations where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'));
select public.review_verification('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','approve','','commercial',(select verification_revision from public.lot_registrations where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'));
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select public.publish_lot('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',(select revision from public.lot_reviews where listing_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'));
do $$ declare file_id uuid:=gen_random_uuid(); object_name text; begin
 object_name:=auth.uid()::text||'/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/'||file_id::text;
 insert into storage.objects(bucket_id,name,metadata) values ('verification-private',object_name,'{"mimetype":"application/pdf","size":10}');
 perform public.save_verification_document('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','title',file_id,'title.pdf','application/pdf',10);
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
do $$ begin
  begin perform public.review_verification('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','approve','','agricultural',0); raise exception 'Stale review approved';
    exception when raise_exception then if sqlerrm='Stale review approved' then raise; end if; end;
end $$;
select public.review_verification('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','approve','','agricultural',(select verification_revision from public.lot_registrations where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
set local role anon;
do $$ begin
 if not exists(select 1 from public.public_listings where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and is_verified and land_classification='agricultural') then raise exception 'Public listing was not updated immediately'; end if;
 if not exists(select 1 from public.public_listings where listing_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' and is_verified and land_classification='commercial') then raise exception 'Publication did not snapshot verification'; end if;
 begin perform count(*) from public.verification_documents; raise exception 'Anonymous access to verification records'; exception when insufficient_privilege then null; end;
 if exists(select 1 from storage.objects where bucket_id='verification-private') then raise exception 'Anonymous access to private storage'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
select public.review_verification('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','revoke','Please update the title.',null,(select verification_revision from public.lot_registrations where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
do $$ begin if exists(select 1 from public.public_listings where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and is_verified) then raise exception 'Revocation did not remove the badge'; end if; end $$;
rollback;
select 'Verification access, completeness, assignment and immediate public badge passed' as result;
