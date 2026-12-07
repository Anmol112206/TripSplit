-- Allow a member to SELECT their own live_locations row (required for UPSERT / ON CONFLICT),
-- while still requiring mutual active sharing (<= 15m old) to read any other member's position.

drop policy if exists "live_loc_mutual_select" on public.live_locations;

create policy "live_loc_mutual_select" on public.live_locations
  for select using (
    member_id = public.current_member_id(trip_id)
    or (
      updated_at > (now() - interval '15 minutes')
      and public.is_sharing_live_location(trip_id)
    )
  );
