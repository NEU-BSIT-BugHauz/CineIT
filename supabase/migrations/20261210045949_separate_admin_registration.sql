-- Only server-created admin registrations can create new requests.
-- User-editable metadata is never used for authorization.
create function cineit_private.create_registered_admin_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_app_meta_data->>'cineit_admin_application' is distinct from 'true' then return new; end if;
  if new.email is null or new.email_confirmed_at is null then raise exception 'Admin registration requires a valid email'; end if;
  -- Serialize account creation to limit abuse of the public registration and email quota.
  perform pg_advisory_xact_lock(741391, 1);
  if (select count(*) from public.admin_requests where created_at > now()-interval '1 hour') >= 10 then
    raise exception 'Admin registration rate limit reached';
  end if;
  insert into public.admin_requests(user_id,email) values(new.id,lower(new.email));
  -- The earlier admin application trigger locks this Auth account in the same transaction.
  return new;
end;
$$;
revoke all on function cineit_private.create_registered_admin_request() from public, anon, authenticated;
create trigger create_registered_admin_request after insert on auth.users
for each row execute function cineit_private.create_registered_admin_request();

-- Retire the previous customer-to-admin request path; existing requests remain reviewable.
revoke execute on function public.create_admin_request(uuid) from service_role;
