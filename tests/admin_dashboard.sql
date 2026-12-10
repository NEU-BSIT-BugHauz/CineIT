-- Run on a test database with at least two existing confirmed accounts/profiles.
-- All fixture writes are rolled back. Run with the SQL editor/database owner.
begin;
do $$
declare ids uuid[];
begin
  select array_agg(id) into ids from (select id from public.profiles order by id limit 2) p;
  if cardinality(ids) is distinct from 2 then raise exception 'Need two profiles'; end if;
  perform set_config('test.customer_id', ids[1]::text, true);
  perform set_config('test.admin_id', ids[2]::text, true);
  delete from public.admin_members where user_id = ids[1];
  insert into public.admin_members(user_id) values(ids[2]) on conflict do nothing;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.customer_id'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('test.customer_id'),'role','authenticated')::text,true);
do $$
declare amount integer; owner uuid; visible_count integer;
begin
  if exists(select 1 from public.admin_members) then raise exception 'Customer sees admin membership'; end if;
  if (select count(*) from public.profiles) <> 1 then raise exception 'Customer sees other profiles'; end if;
  if has_table_privilege('public.admin_members','INSERT') then raise exception 'Customer can grant admin access'; end if;
  if has_column_privilege('public.demo_bookings','user_id','INSERT') or has_column_privilege('public.demo_bookings','total_amount','INSERT') then raise exception 'Ownership or totals can be forged'; end if;
  insert into public.demo_bookings(movie_title,cinema,format,screening_date,showtime,seats,snacks,payment_method)
  values('Dashboard regression test','SM Mall of Asia','2D Standard',(now() at time zone 'Asia/Manila')::date,'2:15 PM',array['A1','A2'],'[{"id":"drink-water","qty":2}]','Cinema Counter')
  returning total_amount,user_id into amount,owner;
  if amount <> 775 or owner <> current_setting('test.customer_id')::uuid then raise exception 'Wrong computed total or owner'; end if;
  begin
    insert into public.demo_bookings(movie_title,cinema,format,screening_date,showtime,seats,payment_method)
    values('Invalid test','SM Mall of Asia','2D Standard',(now() at time zone 'Asia/Manila')::date,'2:15 PM',array['A4'],'Cinema Counter');
    raise exception 'Occupied seat accepted';
  exception when raise_exception then
    if sqlerrm <> 'Invalid or occupied demo seat' then raise; end if;
  end;
  if exists(select 1 from public.demo_bookings where user_id <> current_setting('test.customer_id')::uuid) then raise exception 'Customer sees other bookings'; end if;
end;
$$;
select set_config('request.jwt.claim.sub',current_setting('test.admin_id'),true);
select set_config('request.jwt.claims',json_build_object('sub',current_setting('test.admin_id'),'role','authenticated')::text,true);
do $$
begin
  if (select count(*) from public.admin_members) <> 1 then raise exception 'Admin cannot verify access'; end if;
  if (select count(*) from public.profiles) < 2 then raise exception 'Admin cannot view profiles'; end if;
  if not exists(select 1 from public.demo_bookings where movie_title='Dashboard regression test' and user_id=current_setting('test.customer_id')::uuid) then raise exception 'Admin cannot view customer bookings'; end if;
end;
$$;
reset role;
set local role anon;
do $$
begin
  if has_table_privilege('public.admin_members','SELECT') or has_table_privilege('public.demo_bookings','SELECT')
    or has_any_column_privilege('public.demo_bookings','INSERT') then raise exception 'Anonymous data access granted'; end if;
end;
$$;
reset role;
rollback;
