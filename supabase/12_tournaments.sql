-- 12 · Tournaments as tables, per club: each tournament, its games (with court and score),
-- and a tournament log. Requires 01–03, 05 (club_events), 06 (try_timestamptz) and 07 (try_date,
-- try_int). Safe to re-run.
--
-- Like club_matches, the tables are filled automatically from each club's saved board
-- (club_state.data.tournaments) by a trigger, so the app doesn't write to them directly.
-- A tournament deleted in the app stays here with removed_at set — the archive keeps it.
-- Games of a draw that was cleared (back to entries) are removed, since they were never played.
--
-- Edit tournaments in the app, not in these tables: direct changes are overwritten on the next save.

-- ---------------------------------------------------------------- tables

create table if not exists public.club_tournaments (
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id text not null,          -- the app's id for the tournament
  name text not null,
  category text not null,               -- singles-women / singles-men / doubles-men / doubles-women / doubles-mixed
  format text not null,                 -- knockout / roundrobin
  play_date date,
  venue text,
  status text not null,                 -- setup / live / done
  entries integer not null default 0,   -- players (singles) or teams (doubles)
  entry_names text[] not null default '{}',
  champion text,                        -- gold: name(s) of the winner once finished (silver/bronze below)
  created_at timestamptz,
  finished_at timestamptz,
  removed_at timestamptz,               -- deleted in the app (kept here as history)
  first_seen timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (club_id, tournament_id)
);
-- Courts set for the tournament (added after the first version of this file).
alter table public.club_tournaments add column if not exists courts text[] not null default '{}';
-- Medals once the gold final and bronze match are played (champion = gold).
alter table public.club_tournaments add column if not exists silver text;
alter table public.club_tournaments add column if not exists bronze text;
create index if not exists club_tournaments_club_date_idx on public.club_tournaments (club_id, play_date desc);

create table if not exists public.club_tournament_matches (
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id text not null,
  match_id text not null,               -- the app's id for the game
  round_number integer not null,        -- knockout: 1 = first round … last = final; round robin: round
  stage text,                           -- "Final", "Semifinals", "Round 2", "Pool A · Round 2", "Playoff final", …
  game_number integer,                  -- Game N within the round
  court text,
  side_a text,                          -- player or team name ("Ana & Ben")
  side_b text,
  winner text check (winner in ('A', 'B')),
  winner_name text,
  score_a integer,
  score_b integer,
  played_at timestamptz,                -- when the result was recorded
  first_seen timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (club_id, match_id),
  foreign key (club_id, tournament_id) references public.club_tournaments (club_id, tournament_id) on delete cascade
);
create index if not exists club_tournament_matches_t_idx on public.club_tournament_matches (club_id, tournament_id, round_number);

-- ---------------------------------------------------------------- helpers

-- "Ana & Ben" for an entry id inside a tournament's JSON.
create or replace function public.tournament_entry_name(tournament jsonb, entry_id text)
returns text language sql immutable set search_path = '' as $$
  select string_agg(player ->> 'name', ' & ' order by idx)
  from jsonb_array_elements(
         case when jsonb_typeof(tournament -> 'entries') = 'array' then tournament -> 'entries' else '[]'::jsonb end
       ) as entry
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(entry -> 'players') = 'array' then entry -> 'players' else '[]'::jsonb end
       ) with ordinality as p(player, idx)
  where entry_id is not null and entry ->> 'id' = entry_id;
$$;

-- Knockout round name, counted back from the final.
create or replace function public.tournament_stage(format text, round_number integer, total_rounds integer)
returns text language sql immutable set search_path = '' as $$
  select case
    when format <> 'knockout' then 'Round ' || round_number
    when total_rounds - round_number = 0 then 'Final'
    when total_rounds - round_number = 1 then 'Semifinals'
    when total_rounds - round_number = 2 then 'Quarterfinals'
    else 'Round of ' || power(2, total_rounds - round_number + 1)::integer
  end;
$$;

-- ---------------------------------------------------------------- sync

create or replace function public.sync_club_tournaments_for(target uuid, board jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  list jsonb := case when jsonb_typeof(board -> 'tournaments') = 'array' then board -> 'tournaments' else '[]'::jsonb end;
begin
  -- Tournaments on the board.
  insert into public.club_tournaments (
    club_id, tournament_id, name, category, format, play_date, venue, status, entries, entry_names,
    champion, created_at, finished_at, removed_at, courts, silver, bronze, updated_at
  )
  select distinct on (t ->> 'id')
         target,
         t ->> 'id',
         left(coalesce(nullif(trim(t ->> 'name'), ''), 'Tournament'), 120),
         coalesce(nullif(t ->> 'category', ''), 'singles-men'),
         coalesce(nullif(t ->> 'format', ''), 'knockout'),
         public.try_date(t ->> 'date'),
         left(nullif(trim(t ->> 'venue'), ''), 120),
         coalesce(nullif(t ->> 'status', ''), 'setup'),
         case when jsonb_typeof(t -> 'entries') = 'array' then jsonb_array_length(t -> 'entries') else 0 end,
         coalesce((select array_agg(public.tournament_entry_name(t, e ->> 'id') order by i)
                   from jsonb_array_elements(case when jsonb_typeof(t -> 'entries') = 'array' then t -> 'entries' else '[]'::jsonb end)
                        with ordinality as es(e, i)), '{}'),
         public.tournament_entry_name(t, nullif(t ->> 'championId', '')),
         public.try_timestamptz(t ->> 'createdAt'),
         public.try_timestamptz(t ->> 'finishedAt'),
         null,
         coalesce((select array_agg(left(c, 40) order by i)
                   from jsonb_array_elements_text(case when jsonb_typeof(t -> 'courts') = 'array' then t -> 'courts' else '[]'::jsonb end)
                        with ordinality as cs(c, i)), '{}'),
         public.tournament_entry_name(t, nullif(t -> 'medals' ->> 'silver', '')),
         public.tournament_entry_name(t, nullif(t -> 'medals' ->> 'bronze', '')),
         now()
  from jsonb_array_elements(list) as t
  where coalesce(t ->> 'id', '') <> ''
  on conflict (club_id, tournament_id) do update
    set name = excluded.name,
        category = excluded.category,
        format = excluded.format,
        play_date = excluded.play_date,
        venue = excluded.venue,
        status = excluded.status,
        entries = excluded.entries,
        entry_names = excluded.entry_names,
        champion = excluded.champion,
        created_at = coalesce(excluded.created_at, public.club_tournaments.created_at),
        finished_at = excluded.finished_at,
        removed_at = null,
        courts = excluded.courts,
        silver = excluded.silver,
        bronze = excluded.bronze,
        updated_at = now()
    where (public.club_tournaments.name, public.club_tournaments.category, public.club_tournaments.format,
           public.club_tournaments.play_date, public.club_tournaments.venue, public.club_tournaments.status,
           public.club_tournaments.entry_names, public.club_tournaments.champion,
           public.club_tournaments.finished_at, public.club_tournaments.removed_at, public.club_tournaments.courts,
           public.club_tournaments.silver, public.club_tournaments.bronze)
          is distinct from
          (excluded.name, excluded.category, excluded.format, excluded.play_date, excluded.venue,
           excluded.status, excluded.entry_names, excluded.champion, excluded.finished_at, null::timestamptz,
           excluded.courts, excluded.silver, excluded.bronze);

  -- Deleted in the app: keep the row, mark it removed.
  update public.club_tournaments ct
     set removed_at = now(), updated_at = now()
   where ct.club_id = target
     and ct.removed_at is null
     and not exists (select 1 from jsonb_array_elements(list) as t where t ->> 'id' = ct.tournament_id);

  -- Games (byes are skipped: nobody played).
  insert into public.club_tournament_matches (
    club_id, tournament_id, match_id, round_number, stage, game_number, court, side_a, side_b,
    winner, winner_name, score_a, score_b, played_at, updated_at
  )
  select distinct on (m ->> 'id')
         target,
         t ->> 'id',
         m ->> 'id',
         coalesce(public.try_int(m ->> 'round'), 1),
         case
           -- The semifinal losers' game for bronze (knockout or round-robin medal games).
           when coalesce((m ->> 'bronze')::boolean, false) then 'Bronze match'
           -- Round robin medal games (semifinals, then the gold final) after the round robin.
           when m ->> 'phase' = 'playoff' then 'Playoff ' || lower(public.tournament_stage(
             'knockout',
             coalesce(public.try_int(m ->> 'round'), 1),
             (select max(coalesce(public.try_int(x ->> 'round'), 1)) from jsonb_array_elements(t -> 'matches') as x
               where x ->> 'phase' = 'playoff')))
           when public.try_int(m ->> 'pool') is not null then
             'Pool ' || chr(65 + public.try_int(m ->> 'pool')) || ' · Round ' || coalesce(public.try_int(m ->> 'round'), 1)
           else public.tournament_stage(
             coalesce(t ->> 'format', 'knockout'),
             coalesce(public.try_int(m ->> 'round'), 1),
             (select max(coalesce(public.try_int(x ->> 'round'), 1)) from jsonb_array_elements(t -> 'matches') as x))
         end,
         coalesce(public.try_int(m ->> 'index'), 0) + 1,
         left(nullif(trim(m ->> 'court'), ''), 40),
         public.tournament_entry_name(t, nullif(m ->> 'a', '')),
         public.tournament_entry_name(t, nullif(m ->> 'b', '')),
         case when m ->> 'winner' in ('A', 'B') then m ->> 'winner' end,
         case m ->> 'winner'
           when 'A' then public.tournament_entry_name(t, nullif(m ->> 'a', ''))
           when 'B' then public.tournament_entry_name(t, nullif(m ->> 'b', ''))
         end,
         public.try_int(m ->> 'scoreA'),
         public.try_int(m ->> 'scoreB'),
         public.try_timestamptz(m ->> 'playedAt'),
         now()
  from jsonb_array_elements(list) as t
  cross join lateral jsonb_array_elements(
         case when jsonb_typeof(t -> 'matches') = 'array' then t -> 'matches' else '[]'::jsonb end
       ) as m
  where coalesce(t ->> 'id', '') <> ''
    and coalesce(m ->> 'id', '') <> ''
    and coalesce((m ->> 'bye')::boolean, false) = false
  on conflict (club_id, match_id) do update
    set round_number = excluded.round_number,
        stage = excluded.stage,
        game_number = excluded.game_number,
        court = excluded.court,
        side_a = excluded.side_a,
        side_b = excluded.side_b,
        winner = excluded.winner,
        winner_name = excluded.winner_name,
        score_a = excluded.score_a,
        score_b = excluded.score_b,
        played_at = excluded.played_at,
        updated_at = now()
    where (public.club_tournament_matches.court, public.club_tournament_matches.side_a,
           public.club_tournament_matches.side_b, public.club_tournament_matches.winner,
           public.club_tournament_matches.score_a, public.club_tournament_matches.score_b,
           public.club_tournament_matches.played_at, public.club_tournament_matches.stage)
          is distinct from
          (excluded.court, excluded.side_a, excluded.side_b, excluded.winner,
           excluded.score_a, excluded.score_b, excluded.played_at, excluded.stage);

  -- A draw that was cleared (or redrawn): drop games of tournaments still on the board that no
  -- longer have them. Games of deleted tournaments are kept with the tournament.
  delete from public.club_tournament_matches ctm
   where ctm.club_id = target
     and exists (select 1 from jsonb_array_elements(list) as t where t ->> 'id' = ctm.tournament_id)
     and not exists (
       select 1
       from jsonb_array_elements(list) as t
       cross join lateral jsonb_array_elements(
              case when jsonb_typeof(t -> 'matches') = 'array' then t -> 'matches' else '[]'::jsonb end
            ) as m
       where t ->> 'id' = ctm.tournament_id and m ->> 'id' = ctm.match_id
     );
end;
$$;

create or replace function public.sync_club_tournaments()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.sync_club_tournaments_for(new.club_id, new.data);
  return new;
end;
$$;

drop trigger if exists club_state_sync_tournaments on public.club_state;
create trigger club_state_sync_tournaments
  after insert or update of data on public.club_state
  for each row execute function public.sync_club_tournaments();

-- ---------------------------------------------------------------- tournament log
-- Every tournament action the app records (created, entries, draw, courts, results, champion,
-- deleted) is already saved in club_events with kind 'tournament_…'. This view lists just those,
-- per club and tournament. It runs with the reader's permissions, so club_events' rules apply.

create or replace view public.club_tournament_log
with (security_invoker = true) as
select e.id,
       e.club_id,
       e.details ->> 'tournamentId' as tournament_id,
       e.created_at,
       e.actor_email,
       e.kind,
       e.summary,
       e.details
from public.club_events e
where e.kind like 'tournament%';

-- ---------------------------------------------------------------- access
-- Club members and owners can read their club's rows. Nobody writes directly — only the trigger.

revoke all on public.club_tournaments, public.club_tournament_matches, public.club_tournament_log from anon;
revoke insert, update, delete on public.club_tournaments, public.club_tournament_matches from authenticated;
grant select on public.club_tournaments, public.club_tournament_matches, public.club_tournament_log to authenticated;
revoke execute on function public.sync_club_tournaments_for(uuid, jsonb) from public, anon, authenticated;

alter table public.club_tournaments enable row level security;
alter table public.club_tournament_matches enable row level security;

drop policy if exists "tournaments read" on public.club_tournaments;
create policy "tournaments read" on public.club_tournaments
  for select to authenticated using (public.is_platform_admin() or public.is_club_member(club_id));

drop policy if exists "tournament matches read" on public.club_tournament_matches;
create policy "tournament matches read" on public.club_tournament_matches
  for select to authenticated using (public.is_platform_admin() or public.is_club_member(club_id));

-- Copy every club's existing tournaments in now.
select public.sync_club_tournaments_for(club_id, data) from public.club_state;
