-- Customer email confirmation may be disabled: never treat a claimed email as
-- proof that the caller is the designated reviewer. Pin the existing authorized
-- account's immutable Auth user ID, and fail closed if that account is removed.
create table cineit_private.admin_reviewers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table cineit_private.admin_reviewers enable row level security;
revoke all on cineit_private.admin_reviewers from public, anon, authenticated, service_role;

insert into cineit_private.admin_reviewers(user_id)
select u.id from auth.users u join public.admin_members m on m.user_id=u.id
where lower(u.email)='elias.asne@neu.edu.ph' and u.email_confirmed_at is not null
  and u.deleted_at is null
on conflict do nothing;

create or replace function cineit_private.is_admin_reviewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from cineit_private.admin_reviewers r
      join auth.users u on u.id=r.user_id
      join public.admin_members m on m.user_id=r.user_id
    where r.user_id=auth.uid()
      and lower(u.email)='elias.asne@neu.edu.ph'
      and u.email_confirmed_at is not null and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now())
  );
$$;
revoke all on function cineit_private.is_admin_reviewer() from public, anon;
grant execute on function cineit_private.is_admin_reviewer() to authenticated;
