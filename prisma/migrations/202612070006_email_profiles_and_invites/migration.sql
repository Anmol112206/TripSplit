-- Email profiles, email-based member addition/invites, and removal of OAuth dependency.

alter table public.members
  add column if not exists email text null;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_profiles_email_lower on public.profiles (lower(email));

create table if not exists public.trip_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  email text not null,
  invited_by_member_id uuid not null references public.members(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled')),
  created_at timestamptz not null default now()
);

create unique index if not exists idx_trip_invites_pending_unique
  on public.trip_invites (trip_id, lower(email))
  where status = 'pending';

alter table public.profiles enable row level security;
alter table public.trip_invites enable row level security;

create policy "profiles_own_select" on public.profiles
  for select using (user_id = auth.uid());

create policy "trip_invites_member_select" on public.trip_invites
  for select using (public.is_trip_member(trip_id));

grant select on public.profiles to authenticated;
grant select on public.trip_invites to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.trip_invites;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- Sync profile & claim pending email invites for a user
create or replace function public.internal_claim_invites_for_user(
  p_user_id uuid,
  p_email text,
  p_display_name text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := coalesce(nullif(trim(p_display_name), ''), split_part(v_email, '@', 1), 'Traveler');
  v_inv record;
  v_trip public.trips;
  v_start_ts timestamptz;
  v_eligible_from timestamptz;
  v_member_id uuid;
  v_claimed integer := 0;
begin
  if v_email = '' then
    return 0;
  end if;

  insert into public.profiles (user_id, email, display_name)
  values (p_user_id, v_email, v_name)
  on conflict (user_id) do update
    set email = excluded.email,
        display_name = coalesce(nullif(trim(excluded.display_name), ''), public.profiles.display_name);

  for v_inv in
    select * from public.trip_invites
    where lower(email) = v_email and status = 'pending'
    for update
  loop
    select * into v_trip from public.trips where id = v_inv.trip_id;
    if v_trip.id is not null and not exists (
      select 1 from public.members where trip_id = v_inv.trip_id and user_id = p_user_id
    ) then
      v_start_ts := (v_trip.start_date::timestamp at time zone v_trip.timezone);
      if now() <= v_start_ts then
        v_eligible_from := null;
      else
        v_eligible_from := now();
      end if;

      insert into public.members (trip_id, user_id, display_name, email, role, joined_at, eligible_from, is_active)
      values (v_inv.trip_id, p_user_id, v_name, v_email, 'member', now(), v_eligible_from, true)
      returning id into v_member_id;

      insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, new_values)
      values (v_inv.trip_id, v_member_id, 'member_joined_via_email_invite', 'member', v_member_id::text, jsonb_build_object('email', v_email, 'display_name', v_name));
    end if;

    update public.trip_invites set status = 'accepted' where id = v_inv.id;
    v_claimed := v_claimed + 1;
  end loop;

  return v_claimed;
end;
$$;

-- Trigger on auth.users so new sign-ups get a profile & claim pending trip invites automatically
create or replace function public.handle_auth_user_upsert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null then
    perform public.internal_claim_invites_for_user(
      new.id,
      new.email,
      coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1))
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_auth_user_profile on auth.users;
create trigger trg_auth_user_profile
  after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.handle_auth_user_upsert();

-- Backfill any existing auth.users with email into public.profiles
do $$
declare
  u record;
begin
  for u in select id, email, raw_user_meta_data from auth.users where email is not null loop
    perform public.internal_claim_invites_for_user(
      u.id,
      u.email,
      coalesce(u.raw_user_meta_data->>'display_name', split_part(u.email, '@', 1))
    );
  end loop;
end $$;

-- RPC called by client after sign-in / sign-up
create or replace function public.rpc_sync_my_profile(p_display_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_meta_name text;
  v_claimed integer := 0;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;

  select email, raw_user_meta_data->>'display_name'
  into v_email, v_meta_name
  from auth.users where id = v_user_id;

  if v_email is not null then
    v_claimed := public.internal_claim_invites_for_user(
      v_user_id,
      v_email,
      coalesce(nullif(trim(p_display_name), ''), v_meta_name, split_part(v_email, '@', 1))
    );
  end if;

  return jsonb_build_object('email', v_email, 'claimed_invites', v_claimed);
end;
$$;

-- RPC to add or invite another user to a trip by email
create or replace function public.rpc_invite_member_by_email(
  p_trip_id uuid,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor public.members;
  v_trip public.trips;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_target_user_id uuid;
  v_target_name text;
  v_existing_member_id uuid;
  v_new_member_id uuid;
  v_start_ts timestamptz;
  v_eligible_from timestamptz;
  v_invite_id uuid;
begin
  if v_email = '' or position('@' in v_email) <= 1 then
    raise exception 'Please enter a valid email address';
  end if;

  select * into v_actor from public.members
  where trip_id = p_trip_id and user_id = auth.uid() and is_active = true;
  if v_actor.id is null then
    raise exception 'Only active trip members can add others';
  end if;

  select * into v_trip from public.trips where id = p_trip_id;
  if v_trip.id is null then raise exception 'Trip not found'; end if;

  -- Check registered profile or auth.users
  select p.user_id, p.display_name into v_target_user_id, v_target_name
  from public.profiles p where lower(p.email) = v_email limit 1;

  if v_target_user_id is null then
    select u.id, coalesce(u.raw_user_meta_data->>'display_name', split_part(u.email, '@', 1))
    into v_target_user_id, v_target_name
    from auth.users u where lower(u.email) = v_email limit 1;
  end if;

  if v_target_user_id is not null then
    select id into v_existing_member_id from public.members
    where trip_id = p_trip_id and user_id = v_target_user_id;

    if v_existing_member_id is not null then
      raise exception 'This user is already a member of the trip';
    end if;

    v_start_ts := (v_trip.start_date::timestamp at time zone v_trip.timezone);
    if now() <= v_start_ts then
      v_eligible_from := null;
    else
      v_eligible_from := now();
    end if;

    insert into public.members (trip_id, user_id, display_name, email, role, joined_at, eligible_from, is_active)
    values (p_trip_id, v_target_user_id, v_target_name, v_email, 'member', now(), v_eligible_from, true)
    returning id into v_new_member_id;

    update public.trip_invites set status = 'accepted'
    where trip_id = p_trip_id and lower(email) = v_email and status = 'pending';

    insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, new_values)
    values (p_trip_id, v_actor.id, 'member_added_by_email', 'member', v_new_member_id::text, jsonb_build_object('email', v_email, 'display_name', v_target_name));

    return jsonb_build_object(
      'status', 'added',
      'member_id', v_new_member_id,
      'display_name', v_target_name,
      'email', v_email,
      'join_code', v_trip.join_code
    );
  end if;

  -- User hasn't signed up yet: create visible pending invite
  select id into v_invite_id from public.trip_invites
  where trip_id = p_trip_id and lower(email) = v_email and status = 'pending';

  if v_invite_id is null then
    insert into public.trip_invites (trip_id, email, invited_by_member_id, status)
    values (p_trip_id, v_email, v_actor.id, 'pending')
    returning id into v_invite_id;

    insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, new_values)
    values (p_trip_id, v_actor.id, 'member_invited_by_email', 'trip_invite', v_invite_id::text, jsonb_build_object('email', v_email));
  end if;

  return jsonb_build_object(
    'status', 'invited',
    'invite_id', v_invite_id,
    'email', v_email,
    'join_code', v_trip.join_code
  );
end;
$$;

create or replace function public.rpc_cancel_trip_invite(p_invite_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv public.trip_invites;
  v_actor_id uuid;
begin
  select * into v_inv from public.trip_invites where id = p_invite_id for update;
  if v_inv.id is null then raise exception 'Invite not found'; end if;
  if not public.is_active_trip_member(v_inv.trip_id) then raise exception 'Not authorized'; end if;
  v_actor_id := public.current_member_id(v_inv.trip_id);

  update public.trip_invites set status = 'cancelled' where id = p_invite_id;
  insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, old_values)
  values (v_inv.trip_id, v_actor_id, 'trip_invite_cancelled', 'trip_invite', p_invite_id::text, jsonb_build_object('email', v_inv.email));
end;
$$;

-- Also store creator/joiner email on members when available
create or replace function public.rpc_create_trip(
  p_name text,
  p_origin text,
  p_destination text,
  p_start_date date,
  p_end_date date,
  p_currency text,
  p_timezone text,
  p_display_name text,
  p_upi_id text default null,
  p_budget_minor bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_trip_id uuid;
  v_member_id uuid;
  v_stop1_id uuid;
  v_stop2_id uuid;
  v_join_code text;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select email into v_email from auth.users where id = v_user_id;
  v_join_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.trips (name, origin, destination, start_date, end_date, currency, timezone, join_code, budget_minor, created_by)
  values (trim(p_name), trim(p_origin), trim(p_destination), p_start_date, p_end_date, p_currency, coalesce(nullif(trim(p_timezone), ''), 'Asia/Kolkata'), v_join_code, p_budget_minor, v_user_id)
  returning id into v_trip_id;

  insert into public.members (trip_id, user_id, display_name, email, role, upi_id_masked, joined_at, eligible_from, is_active)
  values (v_trip_id, v_user_id, trim(p_display_name), v_email, 'admin', public.mask_upi_id(p_upi_id), now(), null, true)
  returning id into v_member_id;

  if p_upi_id is not null and length(trim(p_upi_id)) > 0 then
    insert into public.member_upi_profiles (member_id, trip_id, user_id, upi_id)
    values (v_member_id, v_trip_id, v_user_id, trim(p_upi_id));
  end if;

  insert into public.stops (trip_id, order_key, place)
  values (v_trip_id, 1000, trim(p_origin))
  returning id into v_stop1_id;

  insert into public.stops (trip_id, order_key, place)
  values (v_trip_id, 2000, trim(p_destination))
  returning id into v_stop2_id;

  insert into public.legs (trip_id, from_stop_id, to_stop_id, travel_mode)
  values (v_trip_id, v_stop1_id, v_stop2_id, 'car');

  insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, new_values)
  values (v_trip_id, v_member_id, 'trip_created', 'trip', v_trip_id::text, jsonb_build_object('name', p_name, 'join_code', v_join_code));

  return jsonb_build_object('trip_id', v_trip_id, 'member_id', v_member_id, 'join_code', v_join_code);
end;
$$;

create or replace function public.rpc_join_trip(
  p_join_code text,
  p_display_name text,
  p_upi_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_trip public.trips;
  v_existing public.members;
  v_member_id uuid;
  v_eligible_from timestamptz;
  v_start_ts timestamptz;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select email into v_email from auth.users where id = v_user_id;

  select * into v_trip from public.trips
  where upper(join_code) = upper(trim(p_join_code))
  limit 1;

  if v_trip.id is null then
    raise exception 'Invalid join code';
  end if;

  select * into v_existing from public.members
  where trip_id = v_trip.id and user_id = v_user_id;

  if v_existing.id is not null then
    return jsonb_build_object('trip_id', v_trip.id, 'member_id', v_existing.id, 'already_member', true);
  end if;

  v_start_ts := (v_trip.start_date::timestamp at time zone v_trip.timezone);
  if now() <= v_start_ts then
    v_eligible_from := null;
  else
    v_eligible_from := now();
  end if;

  insert into public.members (trip_id, user_id, display_name, email, role, upi_id_masked, joined_at, eligible_from, is_active)
  values (v_trip.id, v_user_id, trim(p_display_name), v_email, 'member', public.mask_upi_id(p_upi_id), now(), v_eligible_from, true)
  returning id into v_member_id;

  if p_upi_id is not null and length(trim(p_upi_id)) > 0 then
    insert into public.member_upi_profiles (member_id, trip_id, user_id, upi_id)
    values (v_member_id, v_trip.id, v_user_id, trim(p_upi_id));
  end if;

  if v_email is not null then
    update public.trip_invites set status = 'accepted'
    where trip_id = v_trip.id and lower(email) = lower(v_email) and status = 'pending';
  end if;

  insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, new_values)
  values (v_trip.id, v_member_id, 'member_joined', 'member', v_member_id::text, jsonb_build_object('display_name', p_display_name, 'eligible_from', v_eligible_from));

  return jsonb_build_object('trip_id', v_trip.id, 'member_id', v_member_id, 'already_member', false);
end;
$$;

grant execute on all functions in schema public to authenticated;
