-- !! PERMANENTLY DELETES THE RECORDS OF EVERY CLUB. THIS CANNOT BE UNDONE. !!
-- Not a setup script: don't run it when setting up a database.
--
-- Deletes: players and guests, courts, default fees, open plays, games, payments, tournaments, logs.
-- Keeps:   clubs, logos, subscription dates, login emails (club_members), logins and owners.
--
-- Before running: close the app on every phone and computer. An open page still holds the old
-- records and would save them back.
--
-- To run it, type DELETE ALL RECORDS between the quotes on the "confirm_text" line.
-- It all happens together: if any step fails, nothing is deleted.

do $$
declare
  confirm_text text := '';
  table_name text;
begin
  if confirm_text <> 'DELETE ALL RECORDS' then
    raise exception 'Nothing was deleted. Type DELETE ALL RECORDS in confirm_text first.';
  end if;

  -- No one can save while this runs.
  lock table public.club_state in exclusive mode;

  -- Empty each club's saved data. The rows must stay: if one is missing, the app uploads the old
  -- copy kept in the browser. Triggers also clear the default fees on the clubs table.
  update public.club_state
     set data = '{"players": [], "rounds": []}'::jsonb
   where club_id is not null;
  insert into public.club_state (club_id)
  select id from public.clubs
  on conflict (club_id) do nothing;

  -- Then the record tables. Any that were never created are skipped.
  foreach table_name in array array[
    'club_tournament_matches', 'club_tournaments', 'club_payments', 'club_matches',
    'club_sessions', 'club_players', 'club_events'
  ] loop
    if to_regclass('public.' || table_name) is not null then
      execute format('delete from public.%I where club_id is not null', table_name);
    end if;
  end loop;
end $$;
