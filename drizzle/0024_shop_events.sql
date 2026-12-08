-- Shop counts (2026-12-07)
--
-- The site had no visitor tracking, so nobody could say how many people
-- who open the shop add a piece, how many of those reach checkout, or
-- what share pick the $25 a month. This table holds one small row per
-- step (src/lib/track.ts sends them, /api/track writes them,
-- /admin/shop reads them).
--
-- No personal data: the step, the piece, whether the monthly rode with
-- it, and a random id kept in the visitor's browser so two steps by the
-- same visitor can be joined. No email, no name, no IP.
--
-- Until this is applied the code treats the missing table as "nothing
-- counted yet": the shop works the same and /admin/shop says so. Safe
-- to run twice. Apply in the Supabase SQL editor (project
-- ttsnwphctjcbtiyijmdf).

CREATE TABLE IF NOT EXISTS shop_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,
  product_id text,
  monthly boolean,
  count integer,
  visitor text,
  path text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_events_created_idx ON shop_events (created_at);
CREATE INDEX IF NOT EXISTS shop_events_event_idx ON shop_events (event, created_at);
