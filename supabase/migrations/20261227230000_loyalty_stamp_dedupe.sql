-- ============================================================================
-- One visit, one stamp
-- 2026-12-27 (audit 2026-12-27, medium batch)
-- ============================================================================
-- `loyalty_add_stamp` inserted an 'earn' event every time it was called, so a double tap (or a
-- retry after a timeout) counted the same visit twice — and ten of those is a free reward. The
-- same till stamping the same customer inside ten seconds is now the same visit: the call
-- returns the current balance with `duplicate: true` instead of writing a second event.
--
-- `loyalty_redeem` needs no change: it takes the customer row FOR UPDATE and refuses once the
-- balance drops below the target, so the second call cannot spend twice.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.loyalty_add_stamp(p_project_id uuid, p_phone text, p_name text DEFAULT NULL::text, p_caller_user_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_caller uuid := coalesce(auth.uid(), case when auth.role() = 'service_role' then p_caller_user_id end);
  v_phone  text := public.loyalty_phone(p_phone);
  v_customer uuid;
  v_name   text := nullif(btrim(coalesce(p_name, '')), '');
  v_balance integer;
begin
  if v_caller is null or not public.is_project_member_for(v_caller, p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;

  insert into public.customers (project_id, phone, name)
  values (p_project_id, v_phone, v_name)
  on conflict (project_id, phone) do update
    -- A later visit may be the first that carries a name; an existing name is never
    -- blanked by an empty field.
    set name = coalesce(excluded.name, public.customers.name)
  returning id into v_customer;

  -- Audit 2026-12-27: a double tap, or a client retry after a timeout, added a second stamp for
  -- the same visit — the second one counted as a purchase that never happened, and ten of those
  -- is a free reward. A stamp from the same till for the same customer inside ten seconds is the
  -- same visit; it is reported back as a duplicate instead of written.
  if exists (
    select 1 from public.loyalty_events e
     where e.customer_id = v_customer
       and e.kind = 'earn'
       and e.actor_user_id = v_caller
       and e.created_at > now() - interval '10 seconds'
  ) then
    select coalesce(sum(stamps), 0)::integer into v_balance
      from public.loyalty_events where customer_id = v_customer;
    return jsonb_build_object('customer_id', v_customer, 'phone', v_phone,
                              'balance', v_balance, 'duplicate', true);
  end if;

  insert into public.loyalty_events (project_id, customer_id, kind, stamps, actor_user_id)
  values (p_project_id, v_customer, 'earn', 1, v_caller);

  select coalesce(sum(stamps), 0)::integer into v_balance
    from public.loyalty_events where customer_id = v_customer;

  return jsonb_build_object('customer_id', v_customer, 'phone', v_phone, 'balance', v_balance);
end;
$function$;

revoke all on function public.loyalty_add_stamp(uuid, text, text, uuid) from public, anon;
grant execute on function public.loyalty_add_stamp(uuid, text, text, uuid) to authenticated, service_role;
