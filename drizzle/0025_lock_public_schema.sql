-- Lock the tables to the website only (2026-12-07)
--
-- What was wrong. Supabase runs a second way into the database next to
-- the one the site uses: a web address (the Data API) that answers
-- anyone who sends the project's "anon" key. Supabase treats that key
-- as public. Every table in the public schema was open to it: row
-- level security was off, there were no policies, and the anon and
-- authenticated roles held every right on all 27 tables (read, add,
-- change, delete, empty). Checked 2026-12-07: acting as anon the
-- database returned all 175 sponsorships, 191 donors and 170
-- donations. The key is not in this repo, its history, the site or
-- the mobile app, and Supabase's request logs for 1 to 7 Dec show no
-- Data API request at all, so nothing says it was used. It was still
-- one leaked key away from every sponsor's name and email.
--
-- What this does, for every table in public that exists when it runs:
--   1. turns row level security on, with no policies, so the Data API
--      roles see no rows even if a grant comes back later;
--   2. takes every right on tables, sequences and functions away from
--      anon and authenticated;
--   3. stops new tables made by postgres from being handed to those
--      two roles automatically (Supabase sets that up by default).
-- It ends by checking its own work and fails, changing nothing, if a
-- table is still open.
--
-- Why the site keeps working. The site, the cron routes and the Stripe
-- webhook all reach Postgres through DATABASE_URL as the postgres role
-- (confirmed in the pooler logs, app name postgres.js). postgres owns
-- every table, and an owner is not subject to row level security
-- unless FORCE is set, which this file does not do. postgres also
-- carries BYPASSRLS. Photo and file uploads (src/lib/storage.ts, the
-- service role key) go through the Storage API and the storage schema,
-- which this file does not touch. service_role keeps its rights: that
-- key is secret and lives only in Vercel.
--
-- From now on: any migration that creates a table also runs
--   ALTER TABLE <name> ENABLE ROW LEVEL SECURITY;
-- Do not add policies or grants for anon or authenticated unless a
-- feature is deliberately built on the Data API.
--
-- To undo one table (there should be no reason to):
--   ALTER TABLE <name> DISABLE ROW LEVEL SECURITY;
--   GRANT ALL ON <name> TO anon, authenticated;
--
-- One block, so it is all or nothing. Safe to run twice. Apply in the
-- Supabase SQL editor (project ttsnwphctjcbtiyijmdf). No code depends
-- on it, so it can go in before or after any deploy.

DO $$
DECLARE
  t record;
  r text;
  still_open text;
BEGIN
  -- 1. Row level security on every table in public.
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relrowsecurity
    ORDER BY c.relname
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;

  -- 2 and 3. The two Data API roles lose what they hold and stop being
  -- handed new tables. A database without these roles (a plain local
  -- Postgres) skips this part.
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);

      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
        EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
      END IF;
    END IF;
  END LOOP;

  -- Check the result. Either failure undoes everything above.
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
    INTO still_open
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relrowsecurity;

  IF still_open IS NOT NULL THEN
    RAISE EXCEPTION 'row level security is still off on: %', still_open;
  END IF;

  SELECT string_agg(DISTINCT c.relname, ', ')
    INTO still_open
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(c.relacl) a
  JOIN pg_roles g ON g.oid = a.grantee
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    AND g.rolname IN ('anon', 'authenticated');

  IF still_open IS NOT NULL THEN
    RAISE EXCEPTION 'anon or authenticated still hold rights on: %', still_open;
  END IF;
END $$;
