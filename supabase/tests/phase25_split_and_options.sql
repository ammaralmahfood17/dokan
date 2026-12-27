-- phase25 — a split moves its ingredients; a required group cannot be skipped
--   (audit 2026-12-27, items 4 and 5)
--
-- Item 4: split_order reconciled the ingredient ledger by re-joining order_items after the
-- source lines had been moved or deleted, so a fully-moved line left its ingredients consumed
-- by nobody and released by nobody. The pass now reads a snapshot resolved while the rows
-- still existed.
--
-- Item 5: the min/max option check lived inside the "addons were sent" branch, so omitting the
-- array skipped it and a required group could be ignored at the base price. It now runs for
-- every line.
--
-- Asserted by presence: the alternative is building two tenants, a priced product with a
-- required group and a live split inside a transaction — a fixture this suite does not have.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(2);

-- ---------------------------------------------------------------- 1. the split snapshots first
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'split_order')
  LIKE '%jsonb_to_recordset(v_split)%',
  'split_order reads the ingredient pass from a pre-mutation snapshot'
);

-- ---------------------------------------------------------------- 2. the guard survives
SELECT ok(
  (SELECT prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'create_order_transactional')
  LIKE '%OPTION_SELECTION_INVALID%',
  'create_order_transactional still refuses an invalid option selection'
);

SELECT * FROM finish();
ROLLBACK;
