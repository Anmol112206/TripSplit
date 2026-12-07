-- Grant schema/table/function privileges for Supabase anon & authenticated roles
-- and fix v_share_amt scalar variable in rpc_request_expense_change.

grant usage on schema public to anon, authenticated;

-- Money & ledger tables remain SELECT-only for authenticated users (all writes via SECURITY DEFINER RPCs)
grant select on
  public.trips,
  public.members,
  public.expenses,
  public.expense_shares,
  public.change_requests,
  public.change_request_approvals,
  public.payments,
  public.audit_log
to authenticated;

-- Non-money collaborative tables governed by RLS policies
grant select, insert, update, delete on
  public.member_upi_profiles,
  public.stops,
  public.legs,
  public.comments,
  public.attachments,
  public.polls,
  public.poll_options,
  public.poll_votes,
  public.rally_pins,
  public.rally_responses,
  public.live_locations
to authenticated;

grant execute on all functions in schema public to authenticated;

-- Fix scalar bigint assignment in rpc_request_expense_change
create or replace function public.rpc_request_expense_change(
  p_expense_id uuid,
  p_request_type text,
  p_reason text,
  p_proposed_payload jsonb,
  p_expected_version integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_exp public.expenses;
  v_actor_id uuid;
  v_affected uuid[];
  v_worse_off uuid[];
  v_m uuid;
  v_old_net bigint;
  v_new_net bigint;
  v_share_amt bigint;
  v_item jsonb;
  v_req_id uuid;
  v_share_sum bigint := 0;
begin
  select * into v_exp from public.expenses where id = p_expense_id for update;
  if v_exp.id is null then raise exception 'Expense not found'; end if;
  if not public.is_active_trip_member(v_exp.trip_id) then raise exception 'Only active members can request changes'; end if;
  if exists (select 1 from public.trips where id = v_exp.trip_id and status = 'closed') then raise exception 'Trip is closed'; end if;
  if v_exp.version <> p_expected_version then raise exception 'Conflict: expense changed concurrently'; end if;

  v_actor_id := public.current_member_id(v_exp.trip_id);

  if p_request_type = 'edit' then
    for v_item in select * from jsonb_array_elements(p_proposed_payload->'shares') loop
      v_share_sum := v_share_sum + (v_item->>'amount_minor')::bigint;
    end loop;
    if v_share_sum <> (p_proposed_payload->>'amount_minor')::bigint then
      raise exception 'Proposed shares do not equal proposed amount';
    end if;
  end if;

  select array_agg(distinct m_id) into v_affected from (
    select v_exp.payer_id as m_id
    union
    select member_id as m_id from public.expense_shares where expense_id = v_exp.id
    union
    select (p_proposed_payload->>'payer_id')::uuid as m_id where p_request_type = 'edit'
    union
    select (elem->>'member_id')::uuid as m_id
    from jsonb_array_elements(coalesce(p_proposed_payload->'shares', '[]'::jsonb)) as elem
    where p_request_type = 'edit'
  ) t where m_id is not null;

  v_worse_off := array[]::uuid[];
  foreach v_m in array v_affected loop
    v_old_net := 0;
    if v_exp.status = 'active' then
      if v_exp.payer_id = v_m then v_old_net := v_old_net + v_exp.amount_minor; end if;
      select coalesce(sum(amount_minor), 0) into v_share_amt
      from public.expense_shares where expense_id = v_exp.id and member_id = v_m;
      v_old_net := v_old_net - coalesce(v_share_amt, 0);
    end if;

    v_new_net := 0;
    if p_request_type = 'restore' then
      if v_exp.payer_id = v_m then v_new_net := v_new_net + v_exp.amount_minor; end if;
      select coalesce(sum(amount_minor), 0) into v_share_amt
      from public.expense_shares where expense_id = v_exp.id and member_id = v_m;
      v_new_net := v_new_net - coalesce(v_share_amt, 0);
    elsif p_request_type = 'edit' then
      if (p_proposed_payload->>'payer_id')::uuid = v_m then
        v_new_net := v_new_net + (p_proposed_payload->>'amount_minor')::bigint;
      end if;
      select coalesce(sum((elem->>'amount_minor')::bigint), 0) into v_share_amt
      from jsonb_array_elements(p_proposed_payload->'shares') as elem
      where (elem->>'member_id')::uuid = v_m;
      v_new_net := v_new_net - coalesce(v_share_amt, 0);
    end if;

    if v_new_net < v_old_net then
      v_worse_off := array_append(v_worse_off, v_m);
    end if;
  end loop;

  insert into public.change_requests (
    trip_id, expense_id, requested_by_member_id, request_type, reason,
    proposed_payload, affected_member_ids, worse_off_member_ids
  ) values (
    v_exp.trip_id, v_exp.id, v_actor_id, p_request_type, p_reason,
    p_proposed_payload, v_affected, v_worse_off
  ) returning id into v_req_id;

  if array_length(v_affected, 1) = 1 and v_affected[1] = v_actor_id then
    perform public.rpc_apply_change_request_internal(v_req_id, v_actor_id);
    return jsonb_build_object('request_id', v_req_id, 'status', 'approved', 'applied_immediately', true);
  end if;

  insert into public.change_request_approvals (request_id, member_id, decision)
  values (v_req_id, v_actor_id, 'approve');

  insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id, new_values)
  values (v_exp.trip_id, v_actor_id, 'change_request_opened', 'change_request', v_req_id::text, jsonb_build_object('expense_id', v_exp.id, 'type', p_request_type));

  return jsonb_build_object('request_id', v_req_id, 'status', 'pending', 'applied_immediately', false);
end;
$$;
