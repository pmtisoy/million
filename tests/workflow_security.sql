-- Transactional integration test for the development database. No rows persist.
begin;
insert into auth.users (id,aud,role,email,encrypted_password,created_at,updated_at) values
('11111111-1111-4111-8111-111111111111','authenticated','authenticated','workflow-owner@example.invalid','',now(),now()),
('22222222-2222-4222-8222-222222222222','authenticated','authenticated','workflow-other@example.invalid','',now(),now()),
('33333333-3333-4333-8333-333333333333','authenticated','authenticated','synthetic-admin@example.invalid','',now(),now());
insert into public.admin_memberships(user_id) values ('33333333-3333-4333-8333-333333333333');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
insert into public.lot_registrations (id,full_name,mobile,relationship,town,barangay,area_sqm,claim_type,use_occupants,road,water,power,offers,known_issues,consent_accepted)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Private Owner','09000000000','owner','Test Town','Private Barangay',500,'unsure','No occupants','Yes','Not sure','Not sure',array['lease'],'Private issue',true);
do $$ begin
  begin perform public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ready','','Not allowed','',array['town']); raise exception 'Owner could moderate';
  exception when raise_exception then if sqlerrm = 'Owner could moderate' then raise; end if; end;
  begin perform public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1); raise exception 'Owner published before approval';
  exception when raise_exception then if sqlerrm = 'Owner published before approval' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
select public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','needs_info','Please clarify access','A test lot','A test description',array['town','area_sqm']);
do $$ begin
  begin perform public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ready','','A test lot','',array['town']); raise exception 'Admin approved before owner submission';
  exception when raise_exception then if sqlerrm = 'Admin approved before owner submission' then raise; end if; end;
  begin perform public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','draft','','Title','',array['mobile']); raise exception 'Private field accepted';
  exception when raise_exception then if sqlerrm = 'Private field accepted' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
do $$ begin if not exists (select 1 from public.lot_reviews where review_status='needs_info' and feedback='Please clarify access') then raise exception 'Owner cannot see feedback'; end if; end $$;
select public.reply_to_review('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','There is road access.');
select public.submit_lot_for_review('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
select public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','ready','','A test lot','A test description',array['town','area_sqm']);
do $$ begin
  begin perform public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',3); raise exception 'Admin published an owner listing';
  exception when raise_exception then if sqlerrm = 'Admin published an owner listing' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
do $$ begin
  if exists (select 1 from public.lot_reviews) then raise exception 'Other owner can see review'; end if;
  begin perform public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',3); raise exception 'Other owner could publish';
  exception when raise_exception then if sqlerrm = 'Other owner could publish' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
do $$ begin
  begin perform public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',0); raise exception 'Stale preview published';
  exception when raise_exception then if sqlerrm = 'Stale preview published' then raise; end if; end;
end $$;
select public.publish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',(select revision from public.lot_reviews where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));
set local role anon;
do $$ declare f jsonb; begin
  select fields into f from public.public_listings where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if f <> '{"town":"Test Town","area_sqm":500}'::jsonb then raise exception 'Unexpected public fields: %',f; end if;
  begin perform count(*) from public.lot_registrations; raise exception 'Anonymous access to private registrations';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
do $$ begin
  begin perform public.moderate_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','draft','','Changed','',array['town']); raise exception 'Admin changed published listing';
  exception when raise_exception then if sqlerrm = 'Admin changed published listing' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
select public.unpublish_lot('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
do $$ begin if exists (select 1 from public.public_listings where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') then raise exception 'Unpublish failed'; end if; end $$;
rollback;
select 'workflow authorization, privacy, stale preview and unpublish passed' as result;
