-- Applicants are locked in Supabase Auth until the designated reviewer approves.
-- A reserved finite ban timestamp distinguishes our lock from independent bans.
create function cineit_private.lock_admin_application() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' then
    update auth.users set banned_until='9999-01-01 00:00:00+00'::timestamptz
      where id=new.user_id and (banned_until is null or banned_until <= now());
  end if;
  return new;
end;
$$;
revoke all on function cineit_private.lock_admin_application() from public, anon, authenticated;
create trigger lock_admin_application after insert on public.admin_requests
for each row execute function cineit_private.lock_admin_application();

-- Existing pending/rejected applicants are subject to the same rule.
update auth.users u set banned_until='9999-01-01 00:00:00+00'::timestamptz
from public.admin_requests r where r.user_id=u.id and r.status in ('pending','rejected')
  and (u.banned_until is null or u.banned_until <= now())
  and not exists(select 1 from public.admin_members m where m.user_id=u.id);

-- Reject previously issued JWTs for applicants, including on direct Data API access.
create function cineit_private.account_access_allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists(
    select 1 from public.admin_requests r where r.user_id=auth.uid()
      and (r.status <> 'approved' or not exists(
        select 1 from auth.sessions s where s.user_id=r.user_id
          and s.id::text=auth.jwt()->>'session_id'
          and s.created_at >= r.reviewed_at
      ))
  );
$$;
revoke all on function cineit_private.account_access_allowed() from public, anon, authenticated;
grant execute on function cineit_private.account_access_allowed() to authenticated;
create function public.account_access_allowed() returns boolean
language sql stable security invoker set search_path = '' as $$
  select cineit_private.account_access_allowed();
$$;
revoke all on function public.account_access_allowed() from public, anon;
grant execute on function public.account_access_allowed() to authenticated;
create policy "Admin application login gate" on public.profiles as restrictive
for all to authenticated using ((select cineit_private.account_access_allowed()))
with check ((select cineit_private.account_access_allowed()));
create policy "Admin application login gate" on public.demo_bookings as restrictive
for all to authenticated using ((select cineit_private.account_access_allowed()))
with check ((select cineit_private.account_access_allowed()));
create policy "Admin application login gate" on public.admin_members as restrictive
for select to authenticated using ((select cineit_private.account_access_allowed()));

create or replace function cineit_private.review_admin_request(request_id uuid, decision text) returns void
language plpgsql security definer set search_path = '' as $$
declare application public.admin_requests;
begin
  if not cineit_private.is_admin_reviewer() then raise exception 'Reviewer access required' using errcode='42501'; end if;
  if decision is null or decision not in ('approved','rejected') then raise exception 'Invalid decision'; end if;
  select * into application from public.admin_requests where id=request_id for update;
  if not found or application.status <> 'pending' then raise exception 'Request is not pending'; end if;
  if decision='approved' then
    -- Lock the auth row; never remove an unrelated active ban.
    perform 1 from auth.users u where u.id=application.user_id
      and lower(u.email)=application.email and u.email_confirmed_at is not null
      and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now()
        or u.banned_until='9999-01-01 00:00:00+00'::timestamptz) for update;
    if not found then raise exception 'Applicant account is unavailable or independently banned'; end if;
    update auth.users set banned_until=null where id=application.user_id
      and banned_until='9999-01-01 00:00:00+00'::timestamptz;
    insert into public.admin_members(user_id) values(application.user_id) on conflict do nothing;
  end if;
  update public.admin_requests set status=decision,reviewed_at=now(),reviewed_by=auth.uid() where id=request_id;
end;
$$;
