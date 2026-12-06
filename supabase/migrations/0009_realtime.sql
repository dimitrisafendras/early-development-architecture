-- Live updates: what one parent logs is on the other parent's screen at once.
--
-- The app read each list when a page opened and again only after a reload, so
-- a feed logged on one phone was not on the other until somebody pulled the
-- page down. Supabase Realtime sends a change of a table to every subscriber
-- who can read the row — but only for the tables in its publication, and a
-- new table is not in it.
--
-- These are the five tables a household shares. No policy changes: Realtime
-- checks each change against the row-level security of the subscriber, so the
-- "own or shared" policies (0004, 0006, 0007) decide who receives it. A DELETE
-- is the exception — Postgres cannot check a row that is gone — and carries
-- only the row's id, which is all the app needs: it treats every event as
-- "this table changed" and reads the list again (`src/lib/liveSync.ts`).
--
-- Idempotent, like the other migrations: a table already in the publication
-- is left alone.

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach t in array array['feed_logs', 'sleep_logs', 'tummy_sessions', 'baby_measurements', 'babies']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$$;
