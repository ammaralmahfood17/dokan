# Migration manifest (owner item E4)

> **How a migration is gated now (owner decisions, 2026-10-17).** `supabase/migrations/` is not a
> staging area: the Supabase GitHub App is installed on this repository and applies what it finds
> there to the production project on every push to `master`, so a file's presence there IS the
> decision to apply it — and the per-migration approval the owner asked for cannot be satisfied by
> pushing the files and waiting for CI, because the push already applies them. The gate is therefore
> a directory: a migration that is written, dry-run and waiting for approval lives in
> **`supabase/pending/`**, which the app never reads. CI applies the files there to a throwaway
> database before running the assertion suite, so a pending file is proven from zero BEFORE the
> owner is asked to approve it; on approval it is `git mv`-ed into `supabase/migrations/` and its
> name added to `supabase/migrations/APPROVED.txt` in the same commit, which
> `scripts/check-migration-approval.mjs` enforces. Flow and rationale:
> `supabase/pending/README.md`. The owner also decided, same day, **not** to delete the three unused
> duplicate `DOKAN_*` Vercel environment variables (their values cannot be read back, and nothing in
> the code reads them) and **yes** to closing GoTrue's own signup endpoint at the platform level
> (`disable_signup = true` in the project's Auth settings) so the refusal is graceful rather than the
> 500 the database guard currently produces — the guard is what makes the boundary true, the setting
> is what makes the answer polite. Applying that setting needs a `sbp_` Management-API token or the
> owner's click; neither is in this repository.

Every migration added on `fix/audit-remediation-20261005`, in order, with its apply timing. The
production ledger head at the time of writing is `20261006130000`, so the five files below are already
applied and the three marked PENDING are not.

| # | file | purpose | destructive | rollback | apply |
|---|---|---|---|---|---|
| 1 | `20261006090000_table_scan_token.sql` | `resolve_table_by_token` (SECURITY DEFINER, pinned `search_path`); unique index on `tables.qrcode` | no | in file | **already applied** |
| 2 | `20261006094000_qr_reprint_flag.sql` | `projects.qr_reprinted_at` + column-scoped UPDATE grant (decision 1's banner) | no | in file | **already applied** |
| 3 | `20261006110000_payment_idempotency.sql` | `record_payment_and_renew` takes `p_client_request_id` + a replay guard | no | in file | **already applied** |
| 4 | `20261006120000_replay_race.sql` | `create_order_transactional` catches `unique_violation` for concurrent same-key submits | no | in file | **already applied** |
| 5 | `20261006130000_subscription_payments_client_request_key.sql` | the client request key column on `subscription_payments` | no | in file | **already applied** |
| 6 | `20261006150000_default_acl_hardening.sql` | revokes the `postgres`-owned default grants that hand new `public` tables to `anon`/`authenticated` (audit T2 #14) | no (grants only) | in file | **PENDING — apply BEFORE or WITH the deploy** |
| 7 | `20261006160000_impersonation_at_rest.sql` | `super_admin_session` may not carry a refresh token; 15-minute ceiling; `used_at` single-use marker (audit T2 #15, A8 option A) | no (constraints + a column; the `DELETE` touches 0 rows) | in file | **PENDING — apply IMMEDIATELY AFTER the deploy** (see below) |
| 8 | `DEFERRED-DDL/20261006140000_drop_dead_schema.sql` | drops `service_requests` + its enum (audit T2 #13) | **yes** | in file | **DEFERRED by decision D1** — re-evaluate 7 days after deploy (OPS-VERIFICATION §13) |

## Why #7 must come after the deploy, and not before

The old production code inserts `super_admin_session` **with** the actor's refresh token. The new
CHECK rejects exactly that, so applying #7 first would break impersonation the moment the migration
lands. Order: deploy the new code (which writes an access token only) → then apply #7.

**Can it be made backward-compatible instead? Not usefully.** `ADD CONSTRAINT … NOT VALID` only skips
the check for EXISTING rows; new inserts are still enforced, so the old code's insert would fail
anyway. With 0 rows in the table there is nothing for `NOT VALID` to spare, and a later `VALIDATE
CONSTRAINT` would be instant. The accepted cost is therefore a short window (super-admin only) where
impersonation is unavailable — recorded in the runbook, step 7.

## Verification after applying #6 and #7

```sql
-- #6: 0 rows (see DRIFT-REPORT §3, query P8)
SELECT count(*) FROM pg_default_acl d JOIN pg_namespace n ON n.oid=d.defaclnamespace,
  LATERAL aclexplode(d.defaclacl) a
 WHERE n.nspname='public' AND a.grantee IN ('anon'::regrole,'authenticated'::regrole);

-- #7: the four constraints and the column
SELECT conname FROM pg_constraint WHERE conrelid='public.impersonation_sessions'::regclass AND contype='c' ORDER BY 1;
SELECT count(*) FROM information_schema.columns WHERE table_name='impersonation_sessions' AND column_name='used_at';

-- #7 behavioural: a refresh token at rest must be refused (expect a CHECK violation)
INSERT INTO public.impersonation_sessions (super_admin_user_id, target_user_id, super_admin_session, target_session, expires_at)
VALUES ('<a user id>', '<another user id>', '{"access_token":"a","refresh_token":"r"}'::jsonb, '{}'::jsonb, now() + interval '10 minutes');
```

---

## Migrations after this manifest (state as of 2026-10-13)

The table at the top stops at the 2026-10-06 remediation set. Everything shipped since is listed
here with the same facts: what it does, whether it is destructive, and its apply state — all
verified against production, not inferred.

| # | file | purpose | destructive | apply |
|---|---|---|---|---|
| 9 | `20261006190000_product_options.sql` | `option_groups` / `option_choices` + their RLS and grants; `create_order_transactional` repriced against option choices; flat addons retired (then dropped) | no (the dropped table held 0 rows) | **applied** — verified by the two tables' existence and the RPC's signature |
| 10 | `20261006200000_drop_legacy_addons.sql` | drops the retired `product_addons` table | no (empty) | **applied** |
| 11 | `20261008100000_phase1_ingredient_inventory.sql` | ingredient inventory: tables, ledger, four SECURITY DEFINER RPCs | no | **applied** — `adjust_ingredient_stock`, `replace_product_recipe` present in `pg_proc` |
| 12 | `20261013120000_upsert_product_with_options.sql` | **new** — one transactional RPC replacing the product editor's ten un-transacted statements (architecture review 2026-10-13, finding P0) | no (a new function + its grants) | **applied 2026-10-13, BEFORE the code deploy — required**, because the deployed modal starts calling it the moment the build lands |

### Verification for #12

```sql
-- exists, is SECURITY INVOKER, and is callable by exactly authenticated + service_role
SELECT p.proname, p.prosecdef, p.proacl::text
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'upsert_product_with_options';
-- expect: prosecdef = f; acl = {postgres=…,service_role=…,authenticated=…}  (no anon, no PUBLIC)
```

Behavioural proof (21 assertions) lives in `supabase/tests/phase8_product_upsert.sql` and runs in
CI's fresh-database job. It was also executed once against **production inside a transaction that
was rolled back in full** (21/21 ok, row counts unchanged afterwards) — the same "prove it on the
real database, leave nothing behind" method used for the earlier audits.


## 2026-10-16 — the Task-2 backend-remediation set (#13–#16)

Four migrations from the backend audit's findings. **Written, dry-run on production inside a
rolled-back transaction (all four applied cleanly and their effects verified), NOT yet applied —
each one needs the owner's own approval, per the standing gate.**

| # | file | purpose | destructive | apply |
|---|---|---|---|---|
| 13 | `20261016120000_role_service_timeouts.sql` | `service_role`: `statement_timeout=15s` + `lock_timeout=8s`; and `idle_in_transaction_session_timeout=30s` on `authenticated`/`anon`/`service_role` — the ONE genuinely unbounded wait left (B-4). Measured before: `anon` 3s · `authenticated` 8s · `authenticator` 8s+8s lock · **`service_role` (none)**, no idle timeout anywhere | no (role settings) | **PENDING approval** |
| 14 | `20261016121000_drop_inert_write_policies.sql` | drops the 2 policies that cannot allow anything because the role holds no matching GRANT: `orders_staff_insert` and `order_audit_logs_insert` (`authenticated` has SELECT only on orders/order_items, table AND column level, so the service-role RPC is the only writer) (B-7). **Scoped back from 4 to 2 by CI**: it first also dropped both `subscription_payments` policies on the same reasoning, and `phase4_5_advisor_hardening.sql` failed — that file asserts every policy on that table caches `auth.uid()` per statement, and removing them makes `bool_and()` over an empty set NULL. Unreachable in production, still pinned as the right shape: they stay | no (they can never fire; dropping makes a future re-grant fail CLOSED) | **PENDING approval** |
| 15 | `20261016122000_drop_misleading_amount_trigger.sql` | drops `orders_validate_amount_on_insert` + its function: it short-circuits for `service_role` — the only role that can insert — and made `create_order_transactional` fail for anyone else with «total_amount must match order_items sum» (measured). The boundary is the absent INSERT grant (B-7) | no | **PENDING approval** |
| 16 | `20261016123000_auth_signup_requires_api_marker.sql` | a BEFORE INSERT trigger on `auth.users` requiring `raw_app_meta_data->>'provisioned_by' = 'dokan-admin-api'`, the marker only the app's route can set (GoTrue maps client input to `user_metadata`, never `app_metadata`). This is what makes the owner's closed-signups decision true at the data layer: `POST /auth/v1/signup` with the PUBLIC anon key answers 422 `weak_password` — GoTrue's own handler, validating a request it would create an account for (B-1) | no — but **it changes who can create accounts**: a user added by hand in the Supabase dashboard is refused | **PENDING approval** |

| 17 | `20261016124000_restore_subscription_payment_policies.sql` | restores the two `subscription_payments` policies that PRODUCTION had lost (repo, ledger and `phase4_5` all expect them). Found by running the repo's own assertions against production: `not ok 8 - subscription payment policies cache auth.uid per statement` with `policies_now=0`. `pg_stat_statements`: the DROP half ran 5 times, the CREATE half 2. Idempotent (`drop … if exists` then create) so a fresh database where `0010` already made them cannot fail | no | **PENDING approval** |

**Drift discovered while fixing (recorded because it is a real repo↔production divergence):**
`subscription_payments` had ZERO policies in production while `0010_subscription_payments.sql` +
`20260928111000_performance_advisor_hardening.sql` create two and the ledger lists both as applied.
Verified: after running #17 inside a rolled-back transaction, `policies_now=2` and `phase4_5` test 8
goes green — so the restore is what closes it. **CORRECTION (measured again, 2026-10-17):** an earlier note in this file said `service_role` holds
only `TRIGGER` on `subscription_payments`. That was WRONG — it came from reading a truncated grant
listing. Grouped properly, `service_role` holds SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES
and TRIGGER on that table, exactly like `postgres`. There is no grant gap and nothing to fix; the
note is corrected here so it is not carried forward as a finding.

### STATUS UPDATE, same day — these five were applied to production by the Supabase GitHub integration

I did not apply them. The `Supabase Preview` check on every push comes from the **Supabase GitHub
App** (`details_url: supabase.com/dashboard/project/ehbsdfnyetvszjcftaxh`), and it deploys the
migrations it finds on the production branch. Pushing the files to `master` therefore applied all
five — the apply columns above are stale, and the "PENDING approval" they carry was overtaken by the
platform within minutes of the push. This matters beyond bookkeeping: **the per-migration approval
gate the owner asked for cannot be enforced by pushing files and waiting.** To gate migrations, the
files must stay out of `master` until approved, or the integration's deploy-on-push must be turned
off in the Supabase project settings.

State verified on production AFTER the integration applied them (read-only, same day):

```
roles            service_role = statement_timeout=15s, lock_timeout=8s, idle_in_transaction=30s
inert_policies   orders_staff_insert=0, order_audit_logs_insert=0
amount trigger   pg_trigger=0, pg_proc=0
auth guard       auth_users_require_api_provisioning = 1
sub_pay policies 2, both caching ( SELECT auth.uid()   <- the drift #17 closed
ledger           44 rows = 44 files in the repo, no divergence
```

All ten `supabase/tests/phase*.sql` files were then run against PRODUCTION (each wrapped in its own
transaction and rolled back): **109 assertions, 0 failed, 0 errors** — including `phase11`, the new
signup-boundary file, and `phase4_5` test 8 that exposed the drift.

The B-1 boundary was also proved end-to-end against the live endpoint, not just in the catalogue:

```
users_before = 4
POST {SUPABASE_URL}/auth/v1/signup  (public anon key, valid payload)
  -> 500 {"error_code":"unexpected_failure","msg":"Database error saving new user"}
users_after  = 4   probe account created: none
```

Before this batch the same endpoint answered 422 `weak_password` — GoTrue's own validation of a
request it would have created an account for. Now the insert is refused by the database. The app's
own path still works: `POST /api/auth/signup` sets `app_metadata.provisioned_by`, which is the
marker the guard requires, and it is the only place in the codebase that creates a user
(`grep -rn "admin.auth.admin.createUser" src/` -> one hit, and it sets the marker).

Side effect to keep in mind: any account created BY HAND in the Supabase dashboard is now refused
until the marker is set. That is the intended enforcement, and the workaround is in migration #16's
header. The cleaner presentation is still the platform setting (`disable_signup = true` in Auth
settings) — the trigger is what makes the boundary true at the data layer, the setting is what makes
the response graceful.

**Ordering constraint for #16:** the code that sets the marker (`src/app/api/auth/signup/route.ts`)
must be DEPLOYED BEFORE the migration is applied, or the app's own signup breaks until the deploy
lands. Apply it after the Vercel build for this batch is Ready.

**Verification already done (production, rolled back, nothing written):**

```sql
-- #13: the timeouts land on the roles the requests actually run as
--   authenticated=statement_timeout=8s,idle_in_transaction_session_timeout=30s
--   anon=statement_timeout=3s,idle_in_transaction_session_timeout=30s
--   service_role=statement_timeout=15s,lock_timeout=8s,idle_in_transaction_session_timeout=30s
-- #14: inert_policies_left=0      #15: amount_trigger=0, amount_func=0
-- #16: auth_guard=1, and behaviourally, in the SAME transaction:
--   an insert without the marker -> NOTICE "EXPECTED: refused (42501): account creation is closed"
--   an insert with the marker    -> NOTICE "EXPECTED: the app provisioning path is accepted"
```

`supabase/tests/phase11_auth_signup_boundary.sql` (4 assertions) pins #16 for CI's fresh-database
job, and `phase4_5_advisor_hardening.sql` drops its two assertions for the removed function
(plan 10 -> 8) with the reason inline.

**Correction to the audit, recorded here so it is not re-filed:** B-10 claimed the two retention
tables had no visible retention index. They DO: `impersonation_sessions_expires_idx (expires_at)`
and `super_admin_audit_log_created_at_idx (created_at DESC)` both exist, so the sweeps are indexed
and the sizes (216KB / 160KB) are just data volume. No migration written for it.

## 2026-10-18 — drop the unused reservations schema (#45)

Production carried `public.reservations`, its `reservation_status` enum, four RLS policies, five
indexes and three SECURITY DEFINER RPCs (`create_reservation` / `update_reservation` /
`delete_reservation`, EXECUTE to `authenticated` + `service_role`) that **no migration in this repo
ever created** — the repo↔production drift recorded in `REMEDIATION.md`. The feature was reverted
(owner decision 2026-10-09) and `src/` has zero references, so the schema is dead weight that also
makes a fresh `db reset` diverge from production.

Measured on production before writing the file: **0 rows**, 0 dependent views, the enum used by
`reservations.status` only, no `anon` EXECUTE, 0 callers in `src/`. Dry-run inside a transaction
that ended in `ROLLBACK`: all five objects dropped, then verified restored.

| # | file | purpose | destructive | rollback | apply |
|---|---|---|---|---|---|
| 45 | `20261018202853_drop_unused_reservations.sql` | drops the dead reservations table + enum + 3 RPCs (repo↔prod drift cleanup) | **yes** (0 rows; no code path uses it) | recreate from the production backup — nothing in the repo defines them | **approved 2026-10-18, applies on the next push to `master`** |
| 46 | `20261019000000_provision_auth_user.sql` | `public.provision_auth_user(email,password,full_name,confirm)` — service_role-only SECURITY DEFINER that writes an `auth.users` + `auth.identities` row in the shape GoTrue expects (the project's token columns default to NULL, so GoTrue's own `admin.createUser` answers 500) | no (adds one function; grants revoked from anon/authenticated) | `drop function public.provision_auth_user(text,text,text,boolean);` | **approved 2026-10-19 at the owner's request («Fix createTestUser»); applied to production and recorded in `supabase_migrations` before the push** |
| 47 | `20261022130000_order_number_resync.sql` | `public.next_order_number()` — the per-day number is now `greatest(counter, max(order_number) for the day) + 1`, so a counter left behind by an out-of-band insert can no longer wedge ordering for the rest of the day | no (function body only; signature/ACL/search_path unchanged) | re-create the previous body: a plain `counter = counter + 1` upsert | **approved 2026-10-22 («موافق»); CI's Fresh-database job applied it to a throwaway DB (Files=13, Tests=130, PASS) and it was dry-run on production inside a ROLLBACK** |
| 48 | `20261023120000_table_sessions.sql` | the core occupancy model: `table_sessions` (explicit busy state with a partial unique index = one open session per table), floor columns on `tables` (`pos_x/pos_y/seats/zone` + CHECKs), `orders.session_id/paid_at`, the attach trigger (`attach_order_session` → `ensure_table_session`), the session↔table match trigger, and the RPCs `ensure_table_session` / `close_table_session` / `collect_table_session` / `table_board` / `auto_close_stale_sessions` (8h cron) plus the `touch_bill_requested` trigger and realtime | no (additive: new table + columns + functions) | drop the table, columns and functions (loses session history) | **approved 2026-10-23; applied to production via the Supabase app** |
| 49 | `20261023130000_table_sessions_hardening.sql` | CI-found hardening: REVOKE the PUBLIC EXECUTE on the three trigger functions (they were created with the default grant) and add the three covering FK indexes (`table_id`, `opened_by`, `closed_by`) the FK rule requires | no (two REVOKEs + three indexes) | re-grant EXECUTE + drop the three indexes | **approved 2026-10-23; applied to production via the Supabase app** |
| 50 | `20261023150000_table_session_extras.sql` | `mark_order_paid()` (collect ONE order, not the whole table) + `table_board()` gains the last-closed session so the floor can show «أُغلق آليًا»; `table_board` is dropped/recreated (return type change) | no (adds one function, recreates another; nothing else depended on it yet) | drop `mark_order_paid` + recreate the previous `table_board` | **approved 2026-10-23; applied to production via the Supabase app** |
| 51 | `20261029120000_close_session_unpaid_guard.sql` | `close_table_session` now requires a forced close + reason when the session has an unpaid balance (not only active orders), so closing a table no longer silently drops unpaid money from `table_board` | no (function body only; signature/ACL/search_path unchanged) | re-create the previous body (guard on `status IN (pending,preparing,ready)` only) | **approved 2026-10-29 («Yes»); CI Fresh-database job applied both to a throwaway DB (green) and each was dry-run on production inside a ROLLBACK** |
| 52 | `20261029121000_clear_bill_on_new_order.sql` | `attach_order_session` clears `bill_requested_at` when a new consumption order lands, so a table that orders again after asking for the bill leaves «بانتظار الفاتورة» | no (trigger body only) | re-create the previous body (attach only, no clear) | **approved 2026-10-29 («Yes»); same CI/dry-run proof as #51** |
| 53 | `20261006170000_service_requests_live.sql` | re-arms «طلب موظف / طلب فاتورة»: adds `service_requests` to the realtime publication and widens the `authenticated` grant to UPDATE so staff can resolve a request (the RLS policy `service_requests_staff` already confines it to project members) | no (realtime publication + a grant) | remove from `supabase_realtime` + revoke the UPDATE grant | **applied 2026-10-06 (out-of-order backfill 2026-10-29)** |
| 54 | `20261014100000_find_user_id_by_email.sql` | `public.find_user_id_by_email(text)` — service_role-only SECURITY DEFINER, one indexed `auth.users` lookup instead of a 1000-row `listUsers` scan in super-admin create-project | no (adds one function; EXECUTE revoked from anon/authenticated) | `drop function public.find_user_id_by_email(text);` | **applied 2026-10-14 (out-of-order backfill 2026-10-29)** |
| 55 | `20261104000735_pos_delivered_items_ready.sql` | adds a `BEFORE INSERT` trigger `order_items_ready_on_delivered` so an item inserted under an order that is already `delivered` (POS sales, created with `initialStatus: 'delivered'`) is recorded `ready` instead of the column default `pending` — keeps the delivered-order/ready-items invariant on the create path | no (adds one trigger function + trigger; idempotent) | `drop trigger if exists trg_order_items_ready_on_delivered on public.order_items; drop function public.order_items_ready_on_delivered();` | **approved 2026-11-04 («Ok do it»); dry-run on production inside a ROLLBACK (function+trigger confirmed absent after); applies on this push via the Supabase app** |
| 56 | `20261104204001_orders_payment_method.sql` | adds `orders.payment_method text` (nullable) + CHECK (`cash` / `benefitpay`) so POS sales can be reported by payment method; the route writes it after create | no (adds a column + CHECK; idempotent) | `alter table public.orders drop constraint if exists orders_payment_method_check; alter table public.orders drop column if exists payment_method;` | **approved 2026-11-04 («Yes»); dry-run on production inside a ROLLBACK (column confirmed absent after); applies on this push via the Supabase app** |
| 57 | `20261112120000_guest_identity.sql` | adds `orders.guest_id uuid` + `orders.guest_label text` (nullable) + CHECK (label 1–40 chars) + partial index `orders_session_guest (session_id, guest_id)` so several customers at one shared table each get a device-scoped identity, a running bill, and a name the staff see on the ticket; `/api/public/order` writes both after `create_order_transactional` (best-effort, same pattern as payment_method) | no (adds two columns + CHECK + index; idempotent) | `alter table public.orders drop index if exists orders_session_guest; alter table public.orders drop constraint if exists orders_guest_label_check; alter table public.orders drop column if exists guest_label; alter table public.orders drop column if exists guest_id;` | **approved 2026-11-12 («نفذها»); dry-run on production inside a ROLLBACK (both columns confirmed absent before, present after, rolled back); applies on this push via the Supabase app** |
| 58 | `20261202000000_h3_role_tightening.sql` | H3 (audit 2026-11-30): `telegram_link_codes.insert`, `telegram_links.insert/delete` and the three `product-images` storage policies move from `is_project_member` to `has_project_role(..., owner/manager)` so a kitchen/staff account can no longer unlink the store's Telegram chat or mutate product photos (the settings/products screens are already owner/manager) | no (drops + recreates policies with a tighter predicate; reads stay member-scoped) | recreate the five policies with `is_project_member` | **approved 2026-12-02 («موافق على الكل»); dry-run on production inside a ROLLBACK (policies recreated, verified, rolled back)** |
| 59 | `20261202010000_super_admin_analytics_rollup.sql` | M8 (audit 2026-11-30): `super_admin_analytics_rollup(hard_cap)` — a service_role-only SECURITY DEFINER that aggregates the platform's non-cancelled orders into one jsonb (per-project and per-day, in Asia/Bahrain day keys) so the analytics Server Component stops pulling raw rows | no (adds one function; EXECUTE revoked from anon/authenticated) | `drop function public.super_admin_analytics_rollup(int);` | **approved 2026-12-02 («موافق على الكل»); dry-run on production inside a ROLLBACK returned the live rollup (164 orders / 75.600 BHD)** |
| 60 | `20261202010100_revoke_analytics_rollup_public.sql` | follow-up to #59: the RPC shipped with the default PUBLIC EXECUTE (CI's anon-grant assertion caught it) — revoke from public/anon/authenticated and re-grant to service_role only | no (REVOKE + GRANT) | re-grant EXECUTE to public | **approved 2026-12-02 (correction within the «موافق على الكل» scope); dry-run on production inside a ROLLBACK left proacl = postgres + service_role only** |
| 61 | `20261202020000_order_cancellation_reason.sql` | F2 (audit 2026-11-30): `orders.cancel_reason/cancelled_at/cancelled_by` + `cancel_order_with_reason()` — a SECURITY DEFINER wrapper that requires a 1–300 char reason, runs `advance_order_status(… 'cancelled')` in the same transaction, then stamps the reason | no (adds three nullable columns + a CHECK + one function; EXECUTE revoked from public/anon) | `drop function cancel_order_with_reason(uuid,text,text,uuid); alter table orders drop constraint orders_cancel_reason_check; drop columns` | **approved 2026-12-02 («Yes do it»); dry-run on production inside a ROLLBACK (columns + function confirmed, rolled back)** |
| 62 | `20261202030000_day_closures.sql` | F6 (audit 2026-11-30): `day_closures` table (RLS: project members read) + `close_business_day(project, caller)` — owner/manager SECURITY DEFINER that rolls today's cash/BenefitPay/cancelled/unpaid/net totals (Asia/Bahrain) and closes every open session; nothing is deleted | no (adds a table + one function; EXECUTE revoked from public/anon) | `drop function close_business_day(uuid,uuid); drop table day_closures;` | **approved 2026-12-02 («Yes do it»); dry-run on production inside a ROLLBACK (table + function confirmed, rolled back)** |
| 63 | `20261202030100_day_closures_index.sql` | follow-up to #62: the composite-FK-leading-index rule requires an index on every FK — `day_closures.project_id` shipped without one (CI caught it) | no (two covering indexes) | `drop index day_closures_project_id_idx; drop index day_closures_closed_by_idx;` | **approved 2026-12-02 (correction within the «Yes do it» scope); dry-run on production inside a ROLLBACK** |
| 64 | `20261202040000_modify_order_items.sql` | F3 (audit 2026-11-30): relax `orders_protect_amounts` (total_amount change allowed ONLY while the transaction-local `dokan.modifying_order` flag is set) + `modify_order_items(order, items, caller)` — a SECURITY DEFINER RPC that locks the order, checks membership + state, restores then re-consumes portion stock for the quantity delta, re-prices the total, and writes an audit 'modified' event (event enum gains 'modified') | no (relaxes one trigger via a GUC the RPC alone sets; adds one function; EXECUTE revoked from public/anon) | `drop function modify_order_items(uuid,jsonb,uuid); drop constraint order_audit_logs_event_check; …` (and re-assert the old guard) | **approved 2026-12-02 («أكمل F3»); dry-run on production inside a ROLLBACK — end-to-end test: 2→3 qty ⇒ total 4→6, stock 8→7, audit row, and a direct UPDATE still raises RLS001** |
| 65 | `20261204120000_guest_push_subscriptions.sql` | «منادي الزبون»: `guest_push_subscriptions` — a delivery address per push endpoint, keyed to the ORDER it serves (never to a client-supplied uuid), RLS enabled with **zero policies** (service-role only) + hourly `pg_cron` purge of expired rows at :17 | no (new table only; no existing object is altered) | `drop table public.guest_push_subscriptions; select cron.unschedule('guest-push-purge');` | **approved 2026-12-05 («وافقت»); dry-run on production inside a transaction that ended in ROLLBACK — table + 5 constraints created, job `guest-push-purge` scheduled, `anon`/`authenticated` denied SELECT+INSERT, 0 policies; after ROLLBACK the table and the cron row were both gone** |
| 66 | `20261204130000_guest_push_project_index.sql` | follow-up to #65: the FK-leading-index rule requires an index on every foreign key — `guest_push_subscriptions.project_id` shipped without one and CI's `phase7_no_permissive` assertion (test 5) caught it on the first push | no (index-only) | `drop index public.guest_push_project;` | **approved 2026-12-05 as a correction within the pager scope; dry-run on production inside a ROLLBACK — index created, 0 unindexed FKs, and the index was gone after the rollback** |
| 67 | `20261205120000_z_report_payment_methods.sql` | Z-report correctness: `collect_table_session` + `mark_order_paid` gain `p_payment_method` (cash\|benefitpay) and write it with `paid_at`; `day_closures.unspecified_total` + a four-bucket `close_business_day` so cash + benefitpay + unspecified + unpaid reconciles to net | no (two functions re-created with a dropped 1-arg overload + one nullable column with a default) | `drop function collect_table_session(uuid,text); …` recreate the 1-arg bodies from 20261023120000/20261023150000, `alter table day_closures drop column unspecified_total` | **approved 2026-12-05 («وافقت، أكمل»); dry-run on production inside a ROLLBACK — measured 0.000 + 0.000 + 4.800 + 3.400 = 8.200 net, a 4.800 hole before the change** |
| 68 | `20261205130000_void_delivered_pos_sale.sql` | «إلغاء بيع»: `orders.source` (qr\|pos) + ONE new state-machine edge `delivered → cancelled`, guarded by `has_project_role_for(...['owner','manager'])` so a handed-over sale can only be voided by a manager (it restores portion/recipe stock through the existing cancel branch) | **additive but behaviour-changing** (a delivered order was terminal) | `alter table orders drop column source;` and recreate `advance_order_status` from `20260928100000_phase2_rbac_order_state.sql` + later patches (remove the delivered edge + the VOID_REQUIRES_MANAGER guard) | **approved 2026-12-05 («وافقت، أكمل»); dry-run on production inside a ROLLBACK — staff call raised VOID_REQUIRES_MANAGER, owner call cancelled the delivered sale, all rolled back** |
| 69 | `20261205140000_day_close_idempotent.sql` | Z-report: `day_closures.business_day` (backfilled from `closed_at`, Asia/Bahrain) + UNIQUE(project, business_day); `close_business_day` accepts the day explicitly and RETURNS an existing closure (`already_closed`) instead of re-summing it; `day_closures.project_id` cascades so tenant teardown works | **behaviour-changing** (a second close used to double every figure) + a dedupe DELETE that removes re-summed duplicates, keeping the oldest | drop the unique index + `business_day`, restore the 2-arg `close_business_day` from #67, restore the FK to NO ACTION | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — close for 2026-12-04 returned net 60.800 = 0 + 3.200 + 45.500 + 12.100, the second call answered `already_closed:true`, and exactly one row existed** |
| 70 | `20261205150000_product_stock_cas.sql` | product save is a compare-and-set: `upsert_product_with_options` gains `p_stock_expected` and only overwrites the stock the caller saw, else `STOCK_CHANGED`. A sale landing while the edit form was open no longer becomes sellable again | no (one function re-created with an extra DEFAULTED parameter; the 11-arg overload is dropped to avoid ambiguity) | recreate the 11-arg body from `20261013120000`, re-issue grants | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — `STOCK_CHANGED` present in the deployed body, grants `authenticated`+`service_role` only** |
| 71 | `20261205160000_order_edit_guards.sql` | order edits refuse an empty order (`ORDER_EMPTY`) and any total change on a PAID order (`PAID_ORDER_NOT_EDITABLE`): money collected is refunded or voided, never edited away | **behaviour-changing** (editing a paid order now fails) | recreate `modify_order_items` from #64 without the two guards | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — both guards present, `create or replace` kept the ACL intact** |
| 72 | `20261205170000_order_edit_ingredients.sql` | an order edit moves the ingredient stock with it: `modify_order_items` snapshots the recipe cost before and after, applies only the per-ingredient delta, raises `OUT_OF_INGREDIENT_STOCK` when an increase cannot be covered, and books each change as an `'adjustment'` movement (the `'consume'` rows are unique per order+ingredient and already written at creation) | **behaviour-changing** (editing a quantity now consumes/returns stock; an under-stocked increase fails) | recreate `modify_order_items` from #71 without the reconciliation block | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — 4→5 took the ingredient 100→98 with `adjustment -2.000`, 5→4 returned it to 100 with `+2.000`, totals 0.900→1.000→0.900, guards intact** |
| 73 | `20261205180000_close_past_day_and_portion_stock.sql` | two regressions from the fixes above: (a) `close_business_day` freed EVERY open session whatever day it closed, so «أغلق يوم أمس» wiped the running shift — a past-day close now reports `tables_closed = 0` and touches no session; (b) `modify_order_items` re-consumed portions with a bare `stock - quantity`, so raising a line past the shelf drove stock NEGATIVE — it now aggregates per product, locks the row and raises `OUT_OF_STOCK` | **behaviour-changing** (a past-day close no longer frees tables; an over-raised line now fails instead of going negative) | recreate both functions from #69/#72 without the two blocks | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — yesterday → `tables_closed 0` with the session still open, today → 7 freed; 4→6 against 5 available raised `OUT_OF_STOCK: شاي احمر (باقي 5.000)` leaving stock 1, 4→5 passed leaving stock 0** |
| 74 | `20261205191000_product_new_badge.sql` | `products.show_new_badge` (boolean, default true) + `upsert_product_with_options` gains `p_show_new_badge boolean DEFAULT NULL`, so the public menu can mark a product added in the last 48h and the merchant can switch the mark off. NULL default is deliberate: an omitted argument must LEAVE the stored value, or the POS would reset a merchant's choice | no (one column + one function re-created with an extra DEFAULTED parameter; the 12-arg overload is dropped to avoid ambiguity) | drop the column and recreate the 12-arg body from #70 | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — `false` → badge off, argument OMITTED → stayed off, `true` → back on; grants re-issued to authenticated+service_role only** |
| 75 | `20261205192000_no_auto_close_sessions.sql` | unschedules `auto-close-table-sessions` (hourly :07, closed every session older than 8 hours — for an evening trade that fires just past midnight and read as «the system closes my day at 12»). A person closes the day now; the function is kept, unscheduled, for rollback | **behaviour-changing** (nothing closes a table session automatically; an unclosed session stays open until staff closes it) | re-schedule with `cron.schedule('auto-close-table-sessions','7 * * * *','SELECT public.auto_close_stale_sessions();')` | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — job count 0 inside the transaction, back to 1 after the rollback; the other three jobs untouched** |
| 76 | `20261205193000_reschedule_stale_sweep.sql` | restores the hourly sweep from #75 with the two decisions held apart: `auto_close_stale_sessions` closes a session open longer than 8 hours (an abandoned TABLE), and nothing closes a BUSINESS DAY — that stays the staff's button. Writes no `day_closures` row and touches no order | **behaviour-changing** (an 8h+ session is freed again; a shop still selling at ~00:07 loses that first session) | unschedule with `cron.unschedule('auto-close-table-sessions')` (that is #75) | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — an 8h+1m session was closed with `closed_automatically = true` and «إغلاق آلي — تجاوزت الجلسة 8 ساعات», a fresh one untouched; the job reappears as `7 * * * *` and vanishes with the rollback** |
| 77 | `20261205210000_refund_bucket_and_net_restore.sql` | (a) `day_closures.refunded_total/refunded_count` + `close_business_day` fills them, so a PAID order cancelled later is reported as a refund instead of silently leaving every bucket; (b) the day window is `coalesce(paid_at, created_at)`, so money collected after midnight lands on the day it was collected; (c) the cancel restore sums `consume` **and** `adjustment` movements, so an edit-then-cancel no longer over-credits the shelf | **behaviour-changing** (report figures move to the collection day; a voided paid sale now shows as «مسترجَع») | drop the two columns, recreate both functions from #73 (close) / #68 (advance) | **approved 2026-12-05 («وافقت»); dry-run on production inside a ROLLBACK — voiding a paid 2.500 sale reported `refunded_total 2.500 / refunded_count 1` with `paid_at` still set, and `consume -0.400 + adjustment +0.200` restored exactly +0.200** |
| 78 | `20261205220000_refunds_ledger.sql` | `refunds` ledger (project, order UNIQUE, amount, method, reason, actor, created_at) + `cancel_and_refund_order` (owner/manager; cancels through the state machine and writes the refund in ONE transaction) + `close_business_day` reads the ledger and dates the refund by `refunds.created_at` + `order_audit_logs` gains the `refunded` event | **behaviour-changing** (a paid cancel now REQUIRES a refund method; the report dates refunds by when the money moved) | drop `refunds` + the RPC, restore the inferred refund filter from #77, drop `refunded` from the audit CHECK | **approved 2026-12-05 («موافق»); dry-run on production inside a ROLLBACK — refunded true / amount 3.000, a second call raised `ALREADY_REFUNDED`, the report read 3.000 / 1 from the ledger, `unindexed_fks = 0`** |
| 79 | `20261205230000_money_guards.sql` | BEFORE UPDATE trigger `orders_cancel_guard` (a PAID sale cannot reach `cancelled` without a `refunds` row; an unpaid delivered sale is POS-only and same-business-day) + `cancel_and_refund_order` reordered so the ledger row precedes the transition, and a 0.000 comp cancels cleanly + `close_business_day` gross buckets with `refunded_cash_total` / `refunded_benefitpay_total` / `net_collected`, a refused future day, and `on conflict` closure insert + three `day_closures` columns | **behaviour-changing** (every cancel path is guarded; the day report is gross-minus-refunds) | drop the trigger + `orders_cancel_guard`, restore the `status <> 'cancelled'` bucket filters and the inferred refund bucket, drop the three columns | **approved 2026-12-05 («الموافقة : وافقت»); dry-run inside a ROLLBACK — paid cancel via `advance_order_status` → `REFUND_REQUIRED`, QR void → `VOID_NOT_POS`, 0.000 comp cancelled, `cash 4.500 / refunded_cash 4.500 / net_collected 23.400`, future day → `FUTURE_BUSINESS_DAY`** |
| 80 | `20261205240000_auto_close_by_activity.sql` | `auto_close_stale_sessions()` keyed on LAST ACTIVITY — `greatest(opened_at, newest order on the session)` older than 8 hours — instead of `opened_at` alone; EXECUTE restricted to `service_role` (the cron) | **behaviour-changing** (an old table that is still trading is no longer swept mid-shift) | restore the `opened_at < now() - interval '8 hours'` filter | **approved 2026-12-05 («Agree»); dry-run inside a ROLLBACK — a session opened 10h ago with an order 1h ago stayed open, an idle one closed, `closed_count = 1`** |
| 81 | `20261208034000_platform_suspension.sql` | `projects.suspended_at` (no client grant) makes a super-admin suspension durable: `is_active` is the merchant's open/close switch and `authenticated` may UPDATE it, so a deactivated merchant could PATCH it back and keep selling. `is_project_publicly_available` now also requires `suspended_at IS NULL`; deactivate stamps it; both renewal paths clear it. A `staff_members` BEFORE UPDATE trigger pins `user_id`/`project_id` (never client-writable) and `role` (owner or service_role only), closing the latent self-promotion / cross-tenant path that the narrow column grant hides today | **behaviour-changing** (a suspended store stays cut even if the merchant reopens; staff role/tenant moves raise `42501`) | drop the trigger + `staff_member_identity_guard`, recreate the three functions from #75 / `0008` / `20261006110000`, drop the column | **approved 2026-12-08 («موافق» on Sprint 1); applied to production via psql + ledger row, CI `Fresh database` green afterwards (phase28, 11 assertions)** |
| 82 | `20261208043000_z_report_net_and_close_error.sql` | `close_business_day` computes `net_collected` as gross buckets minus `refunded_total`, so an `'other'` refund (bank transfer / a method added later) is subtracted instead of vanishing while staying in `refunded_total`. `close_table_session` raises `TABLE_HAS_OPEN_ITEMS:<active>:<unpaid>` — the amount travels on the unforced path (active = 0 for a delivered-but-unpaid table); the drawer refreshes and says «حصّلها أول» | **behaviour-changing** (net_collected moves only when an 'other' refund exists; the close error text gains a second number) | recreate `close_business_day` from `20261207190000` and `close_table_session` from `20261029120000` | **approved 2026-12-08 («موافق»); CI `Fresh database` applied it from zero (phase29, 12 assertions) before approval; production applies on push** |
| 83 | `20261209120000_phase0_money_core.sql` | Phase 0 money core: `order_payments` (append-only tender ledger, composite FK to `(order_id, project_id)`, no UPDATE/DELETE policy or grant) + `cash_rounding_profiles` (one active per project, steps 0.005/0.010/0.050/0.100) + `orders.amount_paid/amount_change/rounding_delta` (bounded to ±0.05) + `refunds.original_item_id` + `day_closures.rounding_total` + `mark_order_paid` extended so the paid flip and the tender row commit together (service_role allowed, missing tender repaired idempotently) + a backfill of one ledger row per already-paid order | **behaviour-changing** (every paid path now writes a tender row; a POS sale fails instead of half-recording if the ledger insert fails) | drop `order_payments` + `cash_rounding_profiles`, drop the three `orders` columns, `refunds.original_item_id`, `day_closures.rounding_total`, recreate `mark_order_paid` from its pre-#83 body (no `order_payments` reference) | **approved 2026-12-09 («1. Agree for … 20261209120000_phase0_money_core.sql»); dry-run on production inside a ROLLBACK — 988 paid orders → 988 ledger rows summing 344.200 = the paid total (593 other / 379 benefitpay / 16 cash), 988 `amount_paid` stamps, 0 paid orders without a tender, rollback left 0 tables / 0 columns / 0 patched functions; CI `Fresh database` green with phase30 (13 assertions)** |
| 84 | `20261209150000_phase0_split_tender.sql` | Phase 0 split tender: `settle_order_payments(order, payments jsonb, rounding_delta)` writes the whole tender set (one ledger row per method), the paid flip, `amount_paid`, `amount_change` and `rounding_delta` in ONE transaction; refuses a short bill, a card overpayment, change beyond the cash received, an unknown method and an empty set; returns the recorded facts with `already_paid` on a replay instead of a second set. Grants: authenticated + service_role, anon revoked | **behaviour-changing** (a caller that sends `payments[]` settles through this function; `mark_order_paid` still handles the single-method path) | `drop function public.settle_order_payments(uuid, jsonb, numeric)` | **approved 2026-12-09 («أوافق على الكل»); proven on a replica of the production schema — 0.300 cash + 1.200 benefitpay → 2 rows / 1.500, replay 0 rows, −0.020 delta settles 0.320 with 0.300, and the five refusals + anon denial fire; CI `Fresh database` green with phase31 (6 assertions)** |
| 85 | `20261209180000_z_report_from_ledger.sql` | `close_business_day` buckets a day from the TENDER LEDGER (sum per method, `is_change` excluded) instead of the single `orders.payment_method`, with a fallback to the scalar for any paid order the ledger does not cover; adds `rounding_total` (signed sum of the day's deltas) as its own line so `cash + benefitpay + unspecified − refunded = net_collected` still holds. Without it a split sale files entirely under one method and a rounded sale puts the PRICED total in the drawer | **behaviour-changing** (a split sale now lands in two buckets; a rounded sale is reported at the amount taken) | recreate `close_business_day` from `20261208043000_z_report_and_net_and_close_error.sql` | **approved 2026-12-09 («Continue and finish full phase 0»); dry-run on production inside a ROLLBACK for 2026-12-08 (180 orders): old and new agree to the fil — cash 0.400 / benefitpay 30.300 / unspecified 0.000 / net_total 56.300 / unpaid 25.600 / cancelled 2 / net_collected 30.700 / rounding 0.000, rollback left 0 closures; replica fixture proved a 1.500 split (0.300 cash + 1.200 benefitpay), a −0.020 rounded sale (cash bucket 0.300), a refund 0.300 cash → net 1.500, and the future-day + anon guards; CI `Fresh database` with phase32 (5 assertions)** |
| 86 | `20261209200000_phase1_vat_invoice.sql` | Phase 1 VAT invoice: `projects` gains the supplier identity (legal name AR/EN, VAT no., CR, address AR/EN, receipt footers) and `vat_rate` (NULL = not registered); `orders` gains `net_amount`, `vat_amount` and the buyer block; `invoices` stores one immutable snapshot per order (serial `YYYYMMDD-#####`, structured payload, sha256, `external_id` slot, read-only, FKs `on delete restrict`); `issue_invoice(order)` extracts the tax from VAT-inclusive prices (`vat = round(gross·rate/(100+rate),3)`, residual on the largest line) and a trigger on `paid_at` issues it for every settlement path | **behaviour-changing** (every newly paid order writes an invoice row; with `vat_rate` NULL the document is a plain receipt — `fiscal_title = 'none'`) | drop the trigger + `orders_issue_invoice()`, drop `issue_invoice`, drop `invoices`, drop the 9 project columns and 5 order columns | **approved 2026-12-09 («Agree»); dry-run on production inside a ROLLBACK — unregistered 1.700 sale → title `none`, net 1.700, VAT 0, six real Arabic lines; 10% on a 0.800 sale → net 0.727 / VAT 0.073 with the lines summing to the document and `net_amount` stamped; replica fixture: 1.100 → 1.000/0.100, 3 × 0.333 residual balances, corporate buyer → full invoice, unregistered invents nothing; CI `Fresh database` green with phase33 (8 assertions)** |
| 87 | `20261209220000_phase1b_credit_notes.sql` | A refund now gets a credit note: `invoices` gains `kind` ('invoice'/'credit_note'), `original_invoice_id` (required for a note) and `reason`, unique `(order_id, kind)`; `issue_credit_note` mirrors the ORIGINAL invoice's lines and tax rate, negated, serial `YYYYMMDD-CN#####`; a trigger on `refunds` issues it for every refund path. `fiscal_exports` records one row per document per provider (status `not_configured`, attempts, payload, external id) and a trigger registers every document on insert — the shape a future NBR transmitter writes to. `issue_invoice` re-declared with the new conflict target `(order_id, kind)` | **behaviour-changing** (every refund writes a second document; every invoice/credit note writes an export-queue row) | drop both triggers + their functions, drop `fiscal_exports`, drop the three columns and restore `invoices_order_uq` on `(order_id)`, re-declare `issue_invoice` with `on conflict (order_id)` | **approved 2026-12-09 («موافق»); proven on a replica of the production schema — 0.300 cash refund on a 1.100 invoice → `…-CN00007` net −0.273 / VAT −0.027 / gross −0.300, lines mirrored and negated, referencing the invoice number with the reason; two export rows; a note without an original refused; queue read-only to clients; CI `Fresh database` green with phase34 (8 assertions)** |
| 88 | `20261210000000_phase2_kitchen_tickets.sql` | Kitchen prep record: `kitchen_tickets` (one per fire round per order, unique `(order_id, round)`, `station` reserved) and `kitchen_ticket_items` (append-only per dish: state queued/done/void, snapshotted name/qty/addons, `fired_at`/`done_at`/`voided_at`/`void_reason`); unique live ticket line per order item; four RPCs — `fire_kitchen_ticket` (idempotent), `bump_kitchen_ticket_item`, `unbump_kitchen_ticket_item`, `void_kitchen_ticket_item` (refuses after payment, delegates pricing to `modify_order_items`); trigger `orders_close_tickets_trg` cancels open rounds when an order is cancelled; `orders.status` / `order_items.status` remain and are derived | **behaviour-changing** (writes two tables per fire/tick/void; reads two extra queries per KDS render; an order's readiness now follows its rounds) | drop `orders_close_tickets_trg` + `close_tickets_on_order_cancel`, the four RPCs, then both tables | **approved 2026-12-09 («Agree : 20261210000000_phase2_kitchen_tickets.sql»); replica proof — round 1 from a 2-line order → `preparing`; re-fire idempotent; added dish → round 2 with only that dish; order `ready` only when no round is open; undo reopens; void drops the bill 5.900 → 5.300 with the reason kept and is refused after payment; cancel closes rounds; CI `Fresh database` green with phase35 (8 assertions)** |
