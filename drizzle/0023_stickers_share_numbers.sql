-- A sticker can share a number (2026-12-07)
--
-- Kevin: a sticker bought with a shirt carries the shirt's number, not
-- a number of its own (src/lib/shared-numbers.ts). Migration 0022 made
-- the database refuse a second Printful row on a number, which would
-- refuse that sticker. This remakes the same rule with stickers left
-- out: two shirts can still never print with one number.
--
-- Until this is applied the code sees the old rule and gives a sticker
-- its own number, as before, so it can be applied any time. Safe to
-- run twice.

BEGIN;

DROP INDEX IF EXISTS fulfillments_printful_number_uq;

CREATE UNIQUE INDEX fulfillments_printful_number_uq
  ON fulfillments (order_number)
  WHERE fulfillment_source = 'printful'
    AND order_number IS NOT NULL
    AND product_id IS DISTINCT FROM 'sticker';

COMMIT;
