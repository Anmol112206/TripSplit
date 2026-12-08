-- Ensure mutual live location visibility requires the viewer's own shared location to be fresh (<= 15 minutes).

create or replace function public.is_sharing_live_location(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members me
    join public.live_locations my_loc
      on my_loc.member_id = me.id
     and my_loc.trip_id = p_trip_id
    where me.trip_id = p_trip_id
      and me.user_id = auth.uid()
      and me.is_active = true
      and my_loc.updated_at > (now() - interval '15 minutes')
  );
$$;
