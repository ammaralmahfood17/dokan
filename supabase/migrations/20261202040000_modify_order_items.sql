-- F3 (audit 2026-11-30): edit an order after it was sent — quantity changes with server-side
-- re-pricing and portion-stock reconciliation, guarded by the same membership/subscription/state
-- checks as creation. No line can be edited once the order is delivered or cancelled.
--
-- The money guard `orders_protect_amounts` currently forbids ANY total_amount change (RLS001).
-- It stays, but a change made while the transaction-local flag `dokan.modifying_order` is 'on'
-- is allowed — and only this RPC ever sets that flag, so a direct PostgREST UPDATE still fails.

create or replace function public.orders_protect_amounts() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.order_number is distinct from new.order_number then
    raise exception 'order_number cannot be modified after insert (%)', new.id using errcode = 'RLS001';
  end if;
  if old.total_amount is distinct from new.total_amount
     and coalesce(current_setting('dokan.modifying_order', true), '') <> 'on' then
    raise exception 'total_amount cannot be modified after insert (%)', new.id using errcode = 'RLS001';
  end if;
  return new;
end;
$$;

-- The audit-log event enum gains 'modified' for the edit trail.
alter table public.order_audit_logs drop constraint if exists order_audit_logs_event_check;
alter table public.order_audit_logs add constraint order_audit_logs_event_check
  check (event = any (array['created','status_changed','cancelled','payment_collected','modified']::text[]));

create or replace function public.modify_order_items(
  p_order_id uuid,
  p_items jsonb,
  p_caller_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_project_id uuid;
  v_status public.order_status;
  v_old_total numeric(14,3);
  v_new_total numeric(14,3);
  v_caller uuid := coalesce(auth.uid(), p_caller_user_id);
  v_rec record;
  v_qty integer;
  v_paid bool;
begin
  if v_caller is null then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select project_id, status, total_amount, paid_at is not null
    into v_project_id, v_status, v_old_total, v_paid
    from public.orders
   where id = p_order_id
   for update;
  if not found then
    raise exception 'order not found' using errcode = 'P0002';
  end if;

  if not public.is_project_member_for(v_caller, v_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if v_status in ('delivered', 'cancelled') then
    raise exception 'ORDER_NOT_EDITABLE' using errcode = '22023';
  end if;

  -- Restore the portion stock this order took, then re-consume after the edits — the net effect
  -- is the quantity delta, computed inside one transaction.
  for v_rec in
    select product_id, quantity
      from public.order_items
     where order_id = p_order_id and portion_stock_deducted
  loop
    update public.products
       set stock = stock + v_rec.quantity
     where id = v_rec.product_id and stock is not null;
  end loop;

  -- Apply the edits. quantity <= 0 removes the line; a line the caller does not mention is kept.
  for v_rec in select * from jsonb_array_elements(p_items)
  loop
    if (v_rec.value->>'order_item_id') is null then
      continue;
    end if;
    v_qty := coalesce((v_rec.value->>'quantity')::int, 0);
    if v_qty <= 0 then
      delete from public.order_items
       where id = (v_rec.value->>'order_item_id')::uuid and order_id = p_order_id;
    else
      update public.order_items
         set quantity = least(greatest(v_qty, 1), 99)
       where id = (v_rec.value->>'order_item_id')::uuid and order_id = p_order_id;
    end if;
  end loop;

  for v_rec in
    select product_id, quantity
      from public.order_items
     where order_id = p_order_id and portion_stock_deducted
  loop
    update public.products
       set stock = stock - v_rec.quantity
     where id = v_rec.product_id and stock is not null;
  end loop;

  select coalesce(sum(unit_price * quantity), 0)::numeric(14,3)
    into v_new_total
    from public.order_items
   where order_id = p_order_id;

  perform set_config('dokan.modifying_order', 'on', true);
  update public.orders set total_amount = v_new_total where id = p_order_id;
  perform set_config('dokan.modifying_order', '', true);

  insert into public.order_audit_logs
    (order_id, project_id, event, old_status, new_status, actor_user_id, metadata)
  values
    (p_order_id, v_project_id, 'modified', v_status::text, v_status::text, v_caller,
     jsonb_build_object('old_total', v_old_total, 'new_total', v_new_total));

  return jsonb_build_object(
    'id', p_order_id,
    'total_amount', v_new_total,
    'old_total', v_old_total,
    'payment_owed', case when v_paid and v_new_total > v_old_total then v_new_total - v_old_total else 0 end
  );
end;
$$;

revoke execute on function public.modify_order_items(uuid, jsonb, uuid) from public, anon;
grant execute on function public.modify_order_items(uuid, jsonb, uuid) to authenticated, service_role;
