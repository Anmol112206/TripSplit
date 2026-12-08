-- Enforce unanimous acceptance from ALL affected members on expense deletion ('void').
-- Any affected member rejecting immediately closes the request; no 24h silent majority bypass for deletions.

create or replace function public.rpc_vote_change_request(
  p_request_id uuid,
  p_decision text default null -- null re-evaluates 24h timeout without voting (for non-void edits)
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.change_requests;
  v_actor_id uuid;
  v_has_other_approval boolean;
  v_all_worse_approved boolean;
  v_all_affected_approved boolean;
  v_affected_approvals integer;
  v_worse_rejected boolean;
  v_any_affected_rejected boolean;
begin
  select * into v_req from public.change_requests where id = p_request_id for update;
  if v_req.id is null then raise exception 'Request not found'; end if;
  if v_req.status <> 'pending' then
    return jsonb_build_object('status', v_req.status);
  end if;

  v_actor_id := public.current_member_id(v_req.trip_id);
  if v_actor_id is null then raise exception 'Not a trip member'; end if;

  if p_decision is not null then
    if p_decision not in ('approve', 'reject') then raise exception 'Invalid decision'; end if;
    if not (v_actor_id = any(v_req.affected_member_ids)) then
      raise exception 'Only affected members can vote on this request';
    end if;
    insert into public.change_request_approvals (request_id, member_id, decision)
    values (p_request_id, v_actor_id, p_decision)
    on conflict (request_id, member_id) do update set decision = excluded.decision, created_at = now();
  end if;

  -- Unanimous rule for deleting ('void') an expense
  if v_req.request_type = 'void' then
    select exists (
      select 1 from public.change_request_approvals
      where request_id = p_request_id and decision = 'reject' and member_id = any(v_req.affected_member_ids)
    ) into v_any_affected_rejected;

    if v_any_affected_rejected then
      update public.change_requests set status = 'rejected', resolved_at = now() where id = p_request_id;
      insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id)
      values (v_req.trip_id, v_actor_id, 'change_request_rejected', 'change_request', p_request_id::text);
      return jsonb_build_object('status', 'rejected');
    end if;

    select not exists (
      select 1 from unnest(v_req.affected_member_ids) as a_id
      where not exists (
        select 1 from public.change_request_approvals
        where request_id = p_request_id and member_id = a_id and decision = 'approve'
      )
    ) into v_all_affected_approved;

    if v_all_affected_approved then
      perform public.rpc_apply_change_request_internal(p_request_id, v_actor_id);
      return jsonb_build_object('status', 'approved');
    end if;

    return jsonb_build_object('status', 'pending');
  end if;

  -- Standard PRD rule for 'edit' / 'restore'
  select exists (
    select 1 from public.change_request_approvals
    where request_id = p_request_id and decision = 'reject' and member_id = any(v_req.worse_off_member_ids)
  ) into v_worse_rejected;

  if v_worse_rejected then
    update public.change_requests set status = 'rejected', resolved_at = now() where id = p_request_id;
    insert into public.audit_log (trip_id, actor_member_id, action, entity_type, entity_id)
    values (v_req.trip_id, v_actor_id, 'change_request_rejected', 'change_request', p_request_id::text);
    return jsonb_build_object('status', 'rejected');
  end if;

  select exists (
    select 1 from public.change_request_approvals
    where request_id = p_request_id and decision = 'approve' and member_id <> v_req.requested_by_member_id
  ) into v_has_other_approval;

  if not v_has_other_approval then
    return jsonb_build_object('status', 'pending');
  end if;

  select not exists (
    select 1 from unnest(v_req.worse_off_member_ids) as w_id
    where not exists (
      select 1 from public.change_request_approvals
      where request_id = p_request_id and member_id = w_id and decision = 'approve'
    )
  ) into v_all_worse_approved;

  if v_all_worse_approved then
    perform public.rpc_apply_change_request_internal(p_request_id, v_actor_id);
    return jsonb_build_object('status', 'approved');
  end if;

  if now() - v_req.created_at >= interval '24 hours' then
    select count(*) into v_affected_approvals
    from public.change_request_approvals
    where request_id = p_request_id and decision = 'approve' and member_id = any(v_req.affected_member_ids);

    if v_affected_approvals * 2 > array_length(v_req.affected_member_ids, 1) then
      perform public.rpc_apply_change_request_internal(p_request_id, v_actor_id);
      return jsonb_build_object('status', 'approved');
    end if;
  end if;

  return jsonb_build_object('status', 'pending');
end;
$$;
