-- Additive migration: no existing tables or records are removed.
create table public.admin_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_members enable row level security;
revoke all on public.admin_members from public, anon, authenticated;
grant select on public.admin_members to authenticated;
create policy "Admins can check own membership" on public.admin_members
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Admins can read all profiles" on public.profiles
  for select to authenticated using (
    exists (select 1 from public.admin_members where user_id = (select auth.uid()))
  );

-- Existing public.booking is an unused two-column placeholder; leave it intact.
create table public.demo_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  movie_title text not null check (char_length(trim(movie_title)) between 1 and 200),
  cinema text not null check (cinema in ('SM Mall of Asia','SM Megamall','SM North EDSA','Greenbelt 3','Glorietta 4','Trinoma')),
  format text not null check (format in ('2D Standard','IMAX Laser','Director''s Club','4DX Atmos')),
  screening_date date not null,
  showtime text not null check (showtime in ('11:30 AM','2:15 PM','5:00 PM','8:45 PM','10:30 PM')),
  seats text[] not null,
  snacks jsonb not null default '[]'::jsonb,
  payment_method text not null check (payment_method in ('GCash / Maya','Credit / Debit Card','Cinema Counter')),
  total_amount integer not null default 0 check (total_amount >= 25)
);
create index demo_bookings_user_idx on public.demo_bookings(user_id);
create index demo_bookings_created_idx on public.demo_bookings(created_at desc);

-- The same demo prices and seat restrictions as php-backend/catalog.php.
-- This trigger runs as the caller and cannot elevate privileges.
create function public.validate_demo_booking() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare item jsonb; item_id text; qty integer; price integer; seat text;
  seen_ids text[] := array[]::text[];
begin
  if new.screening_date < (now() at time zone 'Asia/Manila')::date then
    raise exception 'Choose a valid screening date';
  end if;
  if array_ndims(new.seats) is distinct from 1 or cardinality(new.seats) not between 1 and 32
      or cardinality(new.seats) <> (select count(distinct s) from unnest(new.seats) s) then
    raise exception 'Choose unique valid seats';
  end if;
  foreach seat in array new.seats loop
    if seat !~ '^[A-E][1-8]$' or seat in ('A4','A5','B3','C6','C7','D2','D4','E5') then
      raise exception 'Invalid or occupied demo seat';
    end if;
  end loop;
  new.total_amount := 25 + cardinality(new.seats) * case new.format
    when '2D Standard' then 320 when 'IMAX Laser' then 520
    when 'Director''s Club' then 650 when '4DX Atmos' then 580 end;
  if jsonb_typeof(new.snacks) <> 'array' or jsonb_array_length(new.snacks) > 8 then
    raise exception 'Invalid snack selection';
  end if;
  for item in select value from jsonb_array_elements(new.snacks) loop
    item_id := item->>'id';
    if jsonb_typeof(item) <> 'object' or item_id is null or item_id = any(seen_ids)
       or jsonb_typeof(item->'qty') is distinct from 'number'
       or coalesce(item->>'qty','') !~ '^([1-9]|10)$' then
      raise exception 'Invalid snack selection';
    end if;
    qty := (item->>'qty')::integer;
    price := case item_id when 'combo-duo' then 395 when 'combo-solo' then 230
      when 'pop-caramel' then 185 when 'pop-cheese' then 175
      when 'bite-nachos' then 190 when 'bite-hotdog' then 165
      when 'drink-soda' then 95 when 'drink-water' then 55 end;
    if price is null then raise exception 'Invalid snack item'; end if;
    seen_ids := array_append(seen_ids,item_id);
    new.total_amount := new.total_amount + qty * price;
  end loop;
  return new;
end;
$$;
revoke all on function public.validate_demo_booking() from public, anon, authenticated;
create trigger validate_demo_booking before insert on public.demo_bookings
  for each row execute function public.validate_demo_booking();

alter table public.demo_bookings enable row level security;
revoke all on public.demo_bookings from public, anon, authenticated;
grant select on public.demo_bookings to authenticated;
grant insert (id,movie_title,cinema,format,screening_date,showtime,seats,snacks,payment_method)
  on public.demo_bookings to authenticated;
create policy "Members can create own demo booking" on public.demo_bookings
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Members can read own demo bookings" on public.demo_bookings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Admins can read all demo bookings" on public.demo_bookings
  for select to authenticated using (
    exists (select 1 from public.admin_members where user_id = (select auth.uid()))
  );
