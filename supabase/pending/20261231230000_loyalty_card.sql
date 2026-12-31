-- ============================================================================
-- Loyalty card link — PROD-05 (plan v2, 2026-12-31)
-- ============================================================================
-- A read-only card a cashier hands to one customer: an unguessable 32-byte token in
-- the URL, stored as its SHA-256 hash so a leaked customers row is not a leaked card.
-- The page only SHOWS the balance (stamps) — earning and redeeming stay at the till,
-- behind the staff session (loyalty_add_stamp / loyalty_redeem, untouched here).
--
--   customers.card_token_hash        sha256(token) hex; NULL = no live link
--   customers.card_token_issued_at   when the current link was minted
--   customers.card_token_revoked_at  when it was killed (the hash is nulled too)
--
-- Two SECURITY DEFINER RPCs for the staff screen:
--   loyalty_issue_card_token(project, phone)  → { token } (plaintext returned ONCE;
--        the DB keeps only the hash). Replaces any previous link for that customer.
--   loyalty_revoke_card_token(project, phone) → { revoked: true }
-- Both check membership (is_project_member) and are granted to authenticated only.
--
-- The hash column is deliberately NOT granted to authenticated: the screen receives
-- the plaintext from the RPC, nobody needs to read hashes.
--
-- Rollback: drop both functions, drop the index, drop the three columns.
-- ============================================================================

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS card_token_hash text,
  ADD COLUMN IF NOT EXISTS card_token_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS card_token_revoked_at timestamptz;

-- One customer per live token, and the public lookup is by hash.
CREATE UNIQUE INDEX IF NOT EXISTS customers_card_token_hash_uidx
  ON public.customers (card_token_hash)
  WHERE card_token_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION public.loyalty_issue_card_token(p_project_id uuid, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_phone text := public.loyalty_phone(p_phone);
  v_customer uuid;
  v_token text;
begin
  if auth.uid() is null or not public.is_project_member(p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;

  select id into v_customer
    from public.customers
   where project_id = p_project_id and phone = v_phone;
  if v_customer is null then
    raise exception 'CUSTOMER_NOT_FOUND' using errcode = 'no_data_found';
  end if;

  -- 32 random bytes, hex. The plaintext leaves the database once, in this reply;
  -- only sha256(token) is stored, so a customers row alone cannot rebuild the URL.
  v_token := encode(gen_random_bytes(32), 'hex');

  update public.customers
     set card_token_hash = encode(digest(v_token, 'sha256'), 'hex'),
         card_token_issued_at = now(),
         card_token_revoked_at = null
   where id = v_customer;

  return jsonb_build_object('token', v_token);
end;
$function$;

CREATE OR REPLACE FUNCTION public.loyalty_revoke_card_token(p_project_id uuid, p_phone text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_phone text := public.loyalty_phone(p_phone);
  v_customer uuid;
begin
  if auth.uid() is null or not public.is_project_member(p_project_id) then
    raise exception 'not authorized for this project' using errcode = '42501';
  end if;

  select id into v_customer
    from public.customers
   where project_id = p_project_id and phone = v_phone;

  update public.customers
     set card_token_hash = null,
         card_token_revoked_at = now()
   where project_id = p_project_id
     and phone = v_phone
     and card_token_hash is not null;

  return jsonb_build_object('revoked', v_customer is not null);
end;
$function$;

revoke all on function public.loyalty_issue_card_token(uuid, text) from public, anon;
grant execute on function public.loyalty_issue_card_token(uuid, text) to authenticated;
revoke all on function public.loyalty_revoke_card_token(uuid, text) from public, anon;
grant execute on function public.loyalty_revoke_card_token(uuid, text) to authenticated;
