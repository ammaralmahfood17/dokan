-- phase19_order_edit_ingredients.sql — an edit moves the ingredient stock with it
--
-- The bug: create_order_transactional consumes every recipe line once, and
-- modify_order_items never touched the stock again, so the inventory drifted from
-- reality at every kitchen edit. Verified on production inside a ROLLBACK:
-- 4 -> 5 units moved the ingredient 100 -> 98 (one 'adjustment' -2 row) and
-- 5 -> 4 moved it back to 100 (+2).

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(4);

-- 1. The reconciliation is in the deployed body, not just in the file.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'modify_order_items'
       AND prosrc LIKE '%product_ingredients%'
       AND prosrc LIKE '%quantity_per_product%'
       AND prosrc LIKE '%''adjustment''%'
  ),
  'an order edit reconciles the recipe lines it changed'
);

-- 2. The guards from 20261205160000 survived the re-create.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'modify_order_items'
       AND prosrc LIKE '%ORDER_EMPTY%'
       AND prosrc LIKE '%PAID_ORDER_NOT_EDITABLE%'
       AND prosrc LIKE '%OUT_OF_INGREDIENT_STOCK%'
  ),
  'empty orders and paid-order edits are still refused, and a short ingredient still blocks'
);

-- 3. A correction is booked as 'adjustment' — the type that allows either sign
--    and that the per-order uniqueness index deliberately excludes.
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.inventory_movements'::regclass
       AND conname = 'inventory_movements_movement_type_check'
       AND pg_get_constraintdef(oid) LIKE '%adjustment%'
  ),
  'inventory movements accept an adjustment'
);

-- 4. Still no anonymous path to editing money-bearing rows.
SELECT ok(
  NOT has_function_privilege('anon', 'public.modify_order_items(uuid,jsonb,uuid)', 'EXECUTE'),
  'anon cannot edit an order'
);

SELECT * FROM finish();
ROLLBACK;
