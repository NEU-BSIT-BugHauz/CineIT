-- Additive, email-verified admin application and designated reviewer.
create schema if not exists cineit_private;
revoke all on schema cineit_private from public, anon, authenticated;
grant usage on schema cineit_private to authenticated;
create table public.admin_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  notification_status text not null default 'pending' check (notification_status in ('pending','sending','sent','failed')),
  notification_attempts integer not null default 0 check (notification_attempts between 0 and 3),
  notification_attempted_at timestamptz
);
alter table public.admin_requests enable row level security;
revoke all on public.admin_requests from public, anon, authenticated;
grant select on public.admin_requests to authenticated;
grant select, insert, update on public.admin_requests to service_role;
create function cineit_private.is_admin_reviewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.users u where u.id = auth.uid()
    and lower(u.email) = 'elias.asne@neu.edu.ph'
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now())
    and u.deleted_at is null);
$$;
revoke all on function cineit_private.is_admin_reviewer() from public, anon;
grant execute on function cineit_private.is_admin_reviewer() to authenticated;
create policy "Applicants and reviewer can view requests" on public.admin_requests
  for select to authenticated using (user_id = (select auth.uid()) or (select cineit_private.is_admin_reviewer()));

create function public.is_admin_reviewer() returns boolean
language sql stable security invoker set search_path = '' as $$
  select cineit_private.is_admin_reviewer();
$$;
revoke all on function public.is_admin_reviewer() from public, anon;
grant execute on function public.is_admin_reviewer() to authenticated;

-- Explicitly claim the previously authorized, verified reviewer membership.
create function cineit_private.claim_admin_reviewer() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not cineit_private.is_admin_reviewer() then raise exception 'Reviewer access required' using errcode='42501'; end if;
  insert into public.admin_members(user_id) values(auth.uid()) on conflict do nothing;
end;
$$;
revoke all on function cineit_private.claim_admin_reviewer() from public, anon;
grant execute on function cineit_private.claim_admin_reviewer() to authenticated;
create function public.claim_admin_reviewer() returns void
language sql security invoker set search_path = '' as $$ select cineit_private.claim_admin_reviewer(); $$;
revoke all on function public.claim_admin_reviewer() from public, anon;
grant execute on function public.claim_admin_reviewer() to authenticated;

-- Only the trusted function can submit applications, after checking the session.
create function public.create_admin_request(applicant uuid) returns public.admin_requests
language plpgsql security invoker set search_path = '' as $$
declare verified_email text; result public.admin_requests;
begin
  select lower(email) into verified_email from auth.users
    where id=applicant and email_confirmed_at is not null and deleted_at is null
      and (banned_until is null or banned_until <= now());
  if verified_email is null then raise exception 'Verified email required'; end if;
  if exists(select 1 from public.admin_members where user_id=applicant) then
    raise exception 'Already an admin';
  end if;
  insert into public.admin_requests(user_id,email) values(applicant,verified_email)
    on conflict (user_id) do nothing;
  select * into result from public.admin_requests where user_id=applicant;
  return result;
end;
$$;
-- Service role has no direct access to auth.users by default. Definer is restricted
-- to service_role only, and never takes an arbitrary recipient or role.
alter function public.create_admin_request(uuid) security definer;
revoke all on function public.create_admin_request(uuid) from public, anon, authenticated;
grant execute on function public.create_admin_request(uuid) to service_role;

create function cineit_private.review_admin_request(request_id uuid, decision text) returns void
language plpgsql security definer set search_path = '' as $$
declare application public.admin_requests;
begin
  if not cineit_private.is_admin_reviewer() then raise exception 'Reviewer access required' using errcode='42501'; end if;
  if decision is null or decision not in ('approved','rejected') then raise exception 'Invalid decision'; end if;
  select * into application from public.admin_requests where id=request_id for update;
  if not found or application.status <> 'pending' then raise exception 'Request is not pending'; end if;
  if decision='approved' then
    if not exists(select 1 from auth.users u where u.id=application.user_id
        and lower(u.email)=application.email and u.email_confirmed_at is not null
        and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())) then
      raise exception 'Applicant email is no longer verified; reject this request';
    end if;
    insert into public.admin_members(user_id) values(application.user_id) on conflict do nothing;
  end if;
  update public.admin_requests set status=decision,reviewed_at=now(),reviewed_by=auth.uid() where id=request_id;
end;
$$;
revoke all on function cineit_private.review_admin_request(uuid,text) from public, anon;
grant execute on function cineit_private.review_admin_request(uuid,text) to authenticated;
create function public.review_admin_request(request_id uuid, decision text) returns void
language sql security invoker set search_path = '' as $$ select cineit_private.review_admin_request(request_id,decision); $$;
revoke all on function public.review_admin_request(uuid,text) from public, anon;
grant execute on function public.review_admin_request(uuid,text) to authenticated;
