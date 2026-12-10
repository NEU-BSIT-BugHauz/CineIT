-- Regression checks, no persistent changes.
begin;
set local role anon;
do $$
begin
  if has_table_privilege('public.admin_requests','SELECT') or
     has_function_privilege('public.review_admin_request(uuid,text)','EXECUTE') or
     has_function_privilege('public.create_admin_request(uuid)','EXECUTE') then
    raise exception 'Anonymous access granted';
  end if;
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","email":"elias.asne@neu.edu.ph"}',true);
do $$
begin
  if public.is_admin_reviewer() then raise exception 'Unverified JWT email accepted'; end if;
  if has_table_privilege('public.admin_requests','INSERT,UPDATE,DELETE') or
     has_function_privilege('public.create_admin_request(uuid)','EXECUTE') or
     has_table_privilege('public.admin_members','INSERT') then raise exception 'Direct privilege escalation possible'; end if;
  if exists(select 1 from public.admin_requests) then raise exception 'Other users applications visible'; end if;
  begin
    perform public.claim_admin_reviewer();
    raise exception 'Reviewer claim succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.review_admin_request('00000000-0000-4000-8000-000000000001','approved');
    raise exception 'Review succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
rollback;
