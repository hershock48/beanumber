-- Number holds and "tell me when we get there" (2026-12-04)
--
-- number_holds: while a buyer is on the Stripe checkout page, the
-- numbers their Printful pieces will get are held for 30 minutes, so
-- two buyers paying at once never get the same number. A row goes away
-- when the number is printed on their order, when the checkout expires,
-- or when they start a new checkout.
--
-- number_watches: someone looked up a number the shirts have not
-- reached yet and asked to be told when it comes up. One email per
-- watch; notified_at is set when it goes out.
--
-- Both only matter once TEES_VIA_PRINTFUL is on. The code treats a
-- missing table as "no holds, no watches", so this can be applied any
-- time before the switch flips.
--
-- Idempotent. Apply in the Supabase SQL editor (project
-- ttsnwphctjcbtiyijmdf).

CREATE TABLE IF NOT EXISTS number_holds (
  shirt_number integer PRIMARY KEY,
  hold_id text NOT NULL,
  stripe_session_id text,
  custom boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- A number the buyer picked (custom numbers). Added the same day; the
-- ALTER covers a table made before this line was in the file.
ALTER TABLE number_holds ADD COLUMN IF NOT EXISTS custom boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS number_holds_session_idx ON number_holds (stripe_session_id);
CREATE INDEX IF NOT EXISTS number_holds_hold_idx ON number_holds (hold_id);

-- Belt and braces under the advisory lock in assignNumberToFulfillment:
-- the database itself refuses a second Printful order on a number. A
-- clash fails that one order into the admin Retry tab instead of
-- printing two shirts with one number. Printful rows only: in-house
-- numbers are typed by hand at packing. No duplicates exist today.
CREATE UNIQUE INDEX IF NOT EXISTS fulfillments_printful_number_uq
  ON fulfillments (order_number)
  WHERE fulfillment_source = 'printful' AND order_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS number_watches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  shirt_number integer NOT NULL,
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS number_watches_email_number_uq ON number_watches (email, shirt_number);
CREATE INDEX IF NOT EXISTS number_watches_pending_idx ON number_watches (shirt_number) WHERE notified_at IS NULL;
