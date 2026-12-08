-- A reorder can share its number (2026-12-08)
--
-- A monthly sponsor can order another shirt with the number they
-- already hold. Since 2026-12-08 that shirt prints at Printful, so its
-- row is a Printful row carrying a number another Printful row may
-- already carry: the first shirt, or an earlier reorder. The rule from
-- 0022 and 0023 (one Printful row per number) refused that row, and a
-- paid reorder was left with no row at all.
--
-- This remakes the same rule with reorders left out as well as
-- stickers. A reorder is marked by "+reorder" on the first line of its
-- notes (REORDER_NOTE in src/lib/printful/orders-copy.ts). Two NEW
-- orders can still never print with one number.
--
-- The word "sticker" stays in the definition: shirt-numbers.ts reads
-- the index to know stickers may share.
--
-- Safe to apply before or after the code that goes with it, and safe
-- to run twice.

BEGIN;

DROP INDEX IF EXISTS fulfillments_printful_number_uq;

CREATE UNIQUE INDEX fulfillments_printful_number_uq
  ON fulfillments (order_number)
  WHERE fulfillment_source = 'printful'
    AND order_number IS NOT NULL
    AND product_id IS DISTINCT FROM 'sticker'
    AND position('+reorder' in split_part(coalesce(notes, ''), E'\n', 1)) = 0;

COMMIT;
