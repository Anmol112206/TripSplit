-- Seed member_upi_profiles for all demo trip payees so UPI QR & Copy UPI ID work in Pay modal

insert into public.member_upi_profiles (member_id, trip_id, user_id, upi_id)
select
  m.id,
  m.trip_id,
  m.user_id,
  case
    when m.display_name = 'Riya' then 'riya.demo@okhdfcbank'
    when m.display_name = 'Karan' then 'karan.demo@oksbi'
    when m.display_name = 'Neha (Day 4)' then 'neha.demo@okicici'
    else 'aman.demo@okaxis'
  end
from public.members m
join public.trips t on t.id = m.trip_id
where t.is_demo = true
  and m.display_name in ('Riya', 'Karan', 'Neha (Day 4)')
on conflict (member_id) do nothing;

create or replace function public.rpc_seed_demo_trip(p_display_name text default 'Aman')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_trip_id uuid;
  v_join_code text;
  v_aman uuid;
  v_riya uuid;
  v_karan uuid;
  v_neha uuid;
  v_s1 uuid;
  v_s2 uuid;
  v_s3 uuid;
  v_e1 uuid;
  v_e2 uuid;
  v_e3 uuid;
  v_poll_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;

  v_join_code := 'DM' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));

  insert into public.trips (name, origin, destination, start_date, end_date, currency, timezone, join_code, budget_minor, is_demo, created_by)
  values ('Rajasthan Road Trip (Demo)', 'Jaipur', 'Udaipur', current_date - 4, current_date + 2, 'INR', 'Asia/Kolkata', v_join_code, 2000000, true, v_user_id)
  returning id into v_trip_id;

  insert into public.members (trip_id, user_id, display_name, role, upi_id_masked, joined_at, eligible_from, is_active)
  values (v_trip_id, v_user_id, coalesce(nullif(trim(p_display_name), ''), 'Aman'), 'admin', 'ama***@okaxis', now() - interval '6 days', null, true)
  returning id into v_aman;

  insert into public.member_upi_profiles (member_id, trip_id, user_id, upi_id)
  values (v_aman, v_trip_id, v_user_id, 'aman.demo@okaxis');

  insert into public.members (trip_id, user_id, display_name, role, upi_id_masked, joined_at, eligible_from, is_active)
  values (v_trip_id, null, 'Riya', 'member', 'riy***@okhdfcbank', now() - interval '6 days', null, true)
  returning id into v_riya;

  insert into public.member_upi_profiles (member_id, trip_id, user_id, upi_id)
  values (v_riya, v_trip_id, null, 'riya.demo@okhdfcbank');

  insert into public.members (trip_id, user_id, display_name, role, upi_id_masked, joined_at, eligible_from, is_active)
  values (v_trip_id, null, 'Karan', 'member', 'kar***@oksbi', now() - interval '5 days', null, true)
  returning id into v_karan;

  insert into public.member_upi_profiles (member_id, trip_id, user_id, upi_id)
  values (v_karan, v_trip_id, null, 'karan.demo@oksbi');

  insert into public.members (trip_id, user_id, display_name, role, upi_id_masked, joined_at, eligible_from, is_active)
  values (v_trip_id, null, 'Neha (Day 4)', 'member', 'neh***@okicici', now() - interval '1 day', now() - interval '1 day', true)
  returning id into v_neha;

  insert into public.member_upi_profiles (member_id, trip_id, user_id, upi_id)
  values (v_neha, v_trip_id, null, 'neha.demo@okicici');

  insert into public.stops (trip_id, order_key, place, arrival_at, departure_at, stay_duration, notes, lat, lng)
  values (v_trip_id, 1000, 'Jaipur', now() - interval '4 days', now() - interval '2 days', '2 nights', 'Hawa Mahal & Heritage Hotel check-in', 26.9124, 75.7873)
  returning id into v_s1;

  insert into public.stops (trip_id, order_key, place, arrival_at, departure_at, stay_duration, notes, lat, lng)
  values (v_trip_id, 2000, 'Pushkar', now() - interval '2 days', now() - interval '1 day', '1 night', 'Brahma Temple & sunset cafe', 26.4897, 74.5511)
  returning id into v_s2;

  insert into public.stops (trip_id, order_key, place, arrival_at, departure_at, stay_duration, notes, lat, lng)
  values (v_trip_id, 3000, 'Udaipur', now() - interval '1 day', now() + interval '2 days', '3 nights', 'Lake Pichola boat ride; Neha joins here', 24.5854, 73.7125)
  returning id into v_s3;

  insert into public.legs (trip_id, from_stop_id, to_stop_id, travel_mode, notes)
  values (v_trip_id, v_s1, v_s2, 'car', 'NH48 highway drive (~2.5 hrs)'),
         (v_trip_id, v_s2, v_s3, 'train', 'Morning express to Udaipur');

  insert into public.expenses (trip_id, client_id, title, amount_minor, category, occurred_at, payer_id, split_type, is_fixed_cost, notes, created_by_member_id)
  values (v_trip_id, 'demo-hotel-9000', 'Jaipur Heritage Hotel (2 nights)', 900000, 'stay', now() - interval '4 days', v_aman, 'equal', true, 'Advance booking before Neha joined', v_aman)
  returning id into v_e1;
  insert into public.expense_shares (expense_id, member_id, amount_minor) values
    (v_e1, v_aman, 300000), (v_e1, v_riya, 300000), (v_e1, v_karan, 300000);

  insert into public.expenses (trip_id, client_id, title, amount_minor, category, occurred_at, payer_id, split_type, notes, created_by_member_id)
  values (v_trip_id, 'demo-dinner-2400', 'Chokhi Dhani Group Dinner', 240000, 'food', now() - interval '3 days', v_riya, 'equal', 'Day 2 dinner before Neha joined', v_riya)
  returning id into v_e2;
  insert into public.expense_shares (expense_id, member_id, amount_minor) values
    (v_e2, v_aman, 80000), (v_e2, v_riya, 80000), (v_e2, v_karan, 80000);

  insert into public.expenses (trip_id, client_id, title, amount_minor, category, occurred_at, payer_id, split_type, notes, created_by_member_id)
  values (v_trip_id, 'demo-scooter-1200', 'Udaipur Scooter Rentals', 120000, 'transport', now() - interval '12 hours', v_karan, 'equal', 'Neha joined on Day 4', v_karan)
  returning id into v_e3;
  insert into public.expense_shares (expense_id, member_id, amount_minor) values
    (v_e3, v_aman, 30000), (v_e3, v_riya, 30000), (v_e3, v_karan, 30000), (v_e3, v_neha, 30000);

  insert into public.attachments (trip_id, stop_id, title, kind, text_content, uploaded_by_member_id)
  values (v_trip_id, v_s1, 'Heritage Haveli Booking PNR (Demo)', 'text', 'PNR: DEMO-JAI-4829 · Check-in 12:00 PM · 2 Deluxe Rooms', v_aman);

  insert into public.polls (trip_id, question, created_by_member_id, closes_at)
  values (v_trip_id, 'Add Ajmer stop between Jaipur and Pushkar?', v_aman, now() + interval '12 hours')
  returning id into v_poll_id;

  insert into public.poll_options (poll_id, label, action_type, action_payload, sort_order) values
    (v_poll_id, 'Yes — add Ajmer after Jaipur', 'add_stop', jsonb_build_object('after_stop_id', v_s1, 'place', 'Ajmer', 'notes', 'Dargah Sharif & Ana Sagar Lake'), 0),
    (v_poll_id, 'No change — drive straight to Pushkar', 'none', null, 1);

  insert into public.rally_pins (trip_id, created_by_member_id, place, meet_at, notes, lat, lng)
  values (v_trip_id, v_aman, 'Udaipur City Palace Main Gate', now() + interval '45 minutes', 'Meet near the ticket counter before boat boarding', 24.5764, 73.6835);

  insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, new_values)
  values (v_trip_id, v_aman, 'demo_trip_seeded', 'trip', v_trip_id::text, jsonb_build_object('join_code', v_join_code));

  return jsonb_build_object('trip_id', v_trip_id, 'member_id', v_aman, 'join_code', v_join_code);
end;
$$;
