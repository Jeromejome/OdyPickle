-- 13 · One-time copy: moves everything from the old tables (clubs, club_state, …) into the new
-- pickle_ tables. Requires 01–12. Only needed if this database had the old tables.
-- Safe to re-run: rows already copied are skipped. The old tables are left untouched.
--
-- Copies owners, clubs, login emails, each club's board, the game log, and the archive tables
-- (members, open plays, games, payments, tournaments). Old tables that don't exist are skipped.
-- It all happens together: if any step fails, nothing is copied.

do $$
declare
  old_name text;
  cols text;
begin
  -- Keep the original timestamps and authors, and don't create empty boards for copied clubs.
  alter table public.pickle_clubs disable trigger clubs_create_state;
  alter table public.pickle_club_events disable trigger club_events_stamp;

  -- Parents before children (foreign keys).
  foreach old_name in array array[
    'platform_admins', 'clubs', 'club_members', 'club_state', 'club_events',
    'club_players', 'club_sessions', 'club_matches', 'club_payments',
    'club_tournaments', 'club_tournament_matches'
  ] loop
    continue when to_regclass('public.' || old_name) is null;

    -- Only the columns both tables have, so older versions of the old tables still copy.
    select string_agg(quote_ident(n.column_name), ', ' order by n.ordinal_position) into cols
    from information_schema.columns n
    join information_schema.columns o
      on o.table_schema = 'public' and o.table_name = old_name and o.column_name = n.column_name
    where n.table_schema = 'public' and n.table_name = 'pickle_' || old_name;

    execute format(
      'insert into public.%I (%s) %s select %s from public.%I on conflict do nothing',
      'pickle_' || old_name, cols,
      case when old_name = 'club_events' then 'overriding system value' else '' end,
      cols, old_name
    );
  end loop;

  -- New log entries continue after the copied ones.
  perform setval(pg_get_serial_sequence('public.pickle_club_events', 'id'),
                 coalesce((select max(id) from public.pickle_club_events), 0) + 1, false);

  -- Copied clubs that had no board yet get an empty one, as new clubs do.
  insert into public.pickle_club_state (club_id)
  select id from public.pickle_clubs
  on conflict do nothing;

  alter table public.pickle_clubs enable trigger clubs_create_state;
  alter table public.pickle_club_events enable trigger club_events_stamp;
end $$;
