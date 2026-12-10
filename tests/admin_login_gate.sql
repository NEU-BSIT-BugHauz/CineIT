-- Run against a project with a pending application and a designated reviewer.
-- Everything, including the test approval, is rolled back.
begin;

do $$
declare applicant uuid; request uuid; reviewer uuid; 
begin
  select r.id,r.user_id into request, applicant from public.admin_requests r where status='pending' limit 1;
  select user_id into reviewer from cineit_private.admin_reviewers limit 1;
  if applicant is null or reviewer is null then raise exception 'Missing test fixture'; end if;
  if not exists(select 1 from auth.users where id=applicant and banned_until>now()) then raise exception 'Applicant not blocked'; end if;
  perform set_config('request.jwt.claim.sub',applicant::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',applicant::text,'role','authenticated')::text,true);
  if public.account_access_allowed() then raise exception 'Pending JWT accepted'; end if;
  begin
    perform public.review_admin_request(request,'approved');
    raise exception 'Unauthorized approval worked';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',reviewer::text,'role','authenticated')::text,true);
  perform public.review_admin_request(request,'approved');
  if not exists(select 1 from auth.users where id=applicant and banned_until is null) or not exists(select 1 from public.admin_members where user_id=applicant) then raise exception 'Approval did not release lock'; end if;
  perform set_config('request.jwt.claim.sub',applicant::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',applicant::text,'role','authenticated')::text,true);
  if public.account_access_allowed() then raise exception 'Old revoked token accepted following approval'; end if;
end $$;

rollback;
