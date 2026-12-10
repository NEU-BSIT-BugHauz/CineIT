-- Auth creates the user first, then writes trusted app metadata and confirms
-- the email inside the same transaction. Catch either order without creating
-- requests for ordinary users or user-editable metadata.
create or replace function cineit_private.create_registered_admin_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_app_meta_data->>'cineit_admin_application' is distinct from 'true' then return new; end if;
  if tg_op='UPDATE' and old.raw_app_meta_data->>'cineit_admin_application' = 'true' then return new; end if;
  if exists(select 1 from public.admin_requests where user_id=new.id) then return new; end if;
  if new.email is null then raise exception 'Admin registration requires a valid email'; end if;
  perform pg_advisory_xact_lock(741391, 1);
  if (select count(*) from public.admin_requests where created_at > now()-interval '1 hour') >= 10 then
    raise exception 'Admin registration rate limit reached';
  end if;
  insert into public.admin_requests(user_id,email) values(new.id,lower(new.email));
  return new;
end;
$$;
create trigger register_admin_on_auth_metadata_update
after update of raw_app_meta_data on auth.users
for each row execute function cineit_private.create_registered_admin_request();
