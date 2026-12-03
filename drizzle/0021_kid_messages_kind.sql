-- Christmas cards ride the penpal pipeline (2026-12-03)
--
-- Anyone who holds or sponsors a number can send that kid a Christmas
-- card from the kid page: typed, or a photo of a handwritten card. It
-- is a normal sponsor_to_kid row (Kevin approves, the campus team
-- delivers, the kid writes back), tagged kind = 'christmas_card'.
--
-- kind: NULL for every ordinary letter (all rows before this
-- migration), 'christmas_card' for a Christmas card.
--
-- A Christmas card does not spend a holder's included letter and does
-- not wait behind a letter already in the queue, so the one-active-
-- note-per-sponsor-and-kid index now leaves Christmas cards out. The
-- API allows one Christmas card per sponsor, kid and year.
--
-- Idempotent. Apply in the Supabase SQL editor (project
-- ttsnwphctjcbtiyijmdf) BEFORE the code that reads kind deploys.

ALTER TABLE kid_messages ADD COLUMN IF NOT EXISTS kind text;

DROP INDEX IF EXISTS kid_messages_active_per_sponsor_kid_idx;

CREATE UNIQUE INDEX IF NOT EXISTS kid_messages_active_per_sponsor_kid_idx
  ON kid_messages (lower(sponsor_email), child_id)
  WHERE status IN ('awaiting_kevin', 'pending', 'translated')
    AND kind IS DISTINCT FROM 'christmas_card';
