-- Shows how many records each club has. Changes nothing.
-- Run this before 2_clear_all_records.sql, and again after it (every count should be 0).
-- Needs scripts 01 to 12 to have been run.

select c.name as club,
       jsonb_array_length(case when jsonb_typeof(s.data -> 'players') = 'array' then s.data -> 'players' else '[]'::jsonb end) as players_in_app,
       (select count(*) from public.pickle_club_players x where x.club_id = c.id) as players,
       (select count(*) from public.pickle_club_sessions x where x.club_id = c.id) as open_plays,
       (select count(*) from public.pickle_club_matches x where x.club_id = c.id) as open_play_games,
       (select count(*) from public.pickle_club_payments x where x.club_id = c.id) as payments,
       (select count(*) from public.pickle_club_tournaments x where x.club_id = c.id) as tournaments,
       (select count(*) from public.pickle_club_tournament_matches x where x.club_id = c.id) as tournament_games,
       (select count(*) from public.pickle_club_events x where x.club_id = c.id) as log_entries
from public.pickle_clubs c
left join public.pickle_club_state s on s.club_id = c.id
order by c.name;
