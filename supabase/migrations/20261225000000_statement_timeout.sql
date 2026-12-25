-- Every statement the app runs is cancelled after 4 seconds. This bounds a query that stalls on an open
-- connection, and a wait for a cart row lock, so a tool answers TEMPORARILY_UNAVAILABLE within 6 seconds
-- instead of hanging. The cancelled transaction rolls back, so nothing half-done is saved.
-- It is set on the role the app connects as (postgres, locally, in CI and through the Supabase pooler).
-- A role setting is applied when each session starts, so it works through the transaction pooler without
-- per-query code. Sessions already open keep their old value until they reconnect.
alter role postgres set statement_timeout = '4s';
