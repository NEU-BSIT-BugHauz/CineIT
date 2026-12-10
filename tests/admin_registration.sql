-- Regression tests; no persistent changes.
begin;
do $$
declare customer uuid := gen_random_uuid(); applicant uuid := gen_random_uuid(); reviewer uuid; req uuid;
begin
  insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,email_confirmed_at)
  values(customer,customer::text||'@example.invalid','{}','{"full_name":"Test customer","cineit_admin_application":true}',now());
  if exists(select 1 from public.admin_requests where user_id=customer) or exists(select 1 from auth.users where id=customer and banned_until>now()) then raise exception 'Customer was affected'; end if;
  insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,email_confirmed_at)
  values(applicant,applicant::text||'@example.invalid','{}','{"full_name":"Test applicant"}',null);
  -- Match Auth's actual admin-create transaction order.
  update auth.users set raw_app_meta_data='{"cineit_admin_application":true}' where id=applicant;
  update auth.users set email_confirmed_at=now() where id=applicant;
  select id into req from public.admin_requests where user_id=applicant and status='pending';
  if req is null or not exists(select 1 from auth.users where id=applicant and banned_until>now()) then raise exception 'Admin registration is not locked'; end if;
  if exists(select 1 from public.admin_members where user_id=applicant) then raise exception 'Applicant got admin access'; end if;
  if has_function_privilege('service_role','public.create_admin_request(uuid)','EXECUTE') then raise exception 'Old customer request route remains enabled'; end if;
  select user_id into reviewer from cineit_private.admin_reviewers limit 1;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',reviewer::text,'role','authenticated')::text,true);
  perform public.review_admin_request(req,'approved');
  if not exists(select 1 from public.admin_members where user_id=applicant) or not exists(select 1 from auth.users where id=applicant and banned_until is null) then raise exception 'Approval did not unlock'; end if;
end $$;

rollback;
