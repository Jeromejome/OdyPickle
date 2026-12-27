-- 03 · Grants and row-level security. Requires 01 and 02. Safe to re-run.
--
-- Who can do what:
--   Owners (pickle_platform_admins)  read and manage everything.
--   Club admins               read their own club; write its board only while it has access.
--   Signed-out visitors       nothing.

revoke all on public.pickle_platform_admins, public.pickle_clubs, public.pickle_club_members, public.pickle_club_state from anon;
revoke execute on function public.pickle_is_platform_admin(), public.pickle_is_club_member(uuid),
  public.pickle_club_has_access(uuid), public.pickle_claim_memberships() from public, anon;
grant execute on function public.pickle_is_platform_admin(), public.pickle_is_club_member(uuid),
  public.pickle_club_has_access(uuid), public.pickle_claim_memberships() to authenticated;

alter table public.pickle_platform_admins enable row level security;
alter table public.pickle_clubs enable row level security;
alter table public.pickle_club_members enable row level security;
alter table public.pickle_club_state enable row level security;

-- pickle_platform_admins: you can only see your own row. Owners are added with 04_make_owner.sql.
drop policy if exists "admins read self" on public.pickle_platform_admins;
create policy "admins read self" on public.pickle_platform_admins
  for select to authenticated using (user_id = auth.uid());

-- clubs: members see their club; owners see and manage all.
drop policy if exists "clubs read" on public.pickle_clubs;
create policy "clubs read" on public.pickle_clubs
  for select to authenticated using (public.pickle_is_platform_admin() or public.pickle_is_club_member(id));

drop policy if exists "clubs owner write" on public.pickle_clubs;
create policy "clubs owner write" on public.pickle_clubs
  for all to authenticated using (public.pickle_is_platform_admin()) with check (public.pickle_is_platform_admin());

-- pickle_club_members: users see their own memberships; owners manage all.
drop policy if exists "members read" on public.pickle_club_members;
create policy "members read" on public.pickle_club_members
  for select to authenticated using (public.pickle_is_platform_admin() or user_id = auth.uid());

drop policy if exists "members owner write" on public.pickle_club_members;
create policy "members owner write" on public.pickle_club_members
  for all to authenticated using (public.pickle_is_platform_admin()) with check (public.pickle_is_platform_admin());

-- pickle_club_state: members read their club; they can write only while the club has access.
drop policy if exists "state read" on public.pickle_club_state;
create policy "state read" on public.pickle_club_state
  for select to authenticated using (public.pickle_is_platform_admin() or public.pickle_is_club_member(club_id));

drop policy if exists "state insert" on public.pickle_club_state;
create policy "state insert" on public.pickle_club_state
  for insert to authenticated with check (
    public.pickle_is_platform_admin()
    or (public.pickle_is_club_member(club_id) and public.pickle_club_has_access(club_id))
  );

drop policy if exists "state update" on public.pickle_club_state;
create policy "state update" on public.pickle_club_state
  for update to authenticated
  using (
    public.pickle_is_platform_admin()
    or (public.pickle_is_club_member(club_id) and public.pickle_club_has_access(club_id))
  )
  with check (
    public.pickle_is_platform_admin()
    or (public.pickle_is_club_member(club_id) and public.pickle_club_has_access(club_id))
  );
