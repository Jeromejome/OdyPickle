-- 09 · Each club's default open play fees (member / non-member), on the clubs table.
-- Requires 01–03 and 08 (uses pickle_try_numeric). Safe to re-run.
--
-- The club sets its default fees in the app (Open play setup → "Save as the club's default fees").
-- They're saved with the club's board; this trigger copies them to the clubs table so every
-- club's fees are visible in one place. A single older "feePerHead" setting counts for both.

alter table public.pickle_clubs add column if not exists member_fee numeric(10, 2);   -- ₱ per member (null = not set, 0 = free)
alter table public.pickle_clubs add column if not exists guest_fee numeric(10, 2);    -- ₱ per non-member

create or replace function public.pickle_club_fees_from(board jsonb, out member_fee numeric, out guest_fee numeric)
language sql immutable set search_path = '' as $$
  select coalesce(public.pickle_try_numeric(board -> 'settings' ->> 'feeMember'), public.pickle_try_numeric(board -> 'settings' ->> 'feePerHead')),
         coalesce(public.pickle_try_numeric(board -> 'settings' ->> 'feeGuest'), public.pickle_try_numeric(board -> 'settings' ->> 'feePerHead'));
$$;

create or replace function public.pickle_sync_club_fee()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  fees record;
begin
  select * into fees from public.pickle_club_fees_from(new.data);
  update public.pickle_clubs
  set member_fee = fees.member_fee,
      guest_fee = fees.guest_fee
  where id = new.club_id
    and (member_fee, guest_fee) is distinct from (fees.member_fee, fees.guest_fee);
  return new;
end;
$$;

drop trigger if exists club_state_sync_fee on public.pickle_club_state;
create trigger club_state_sync_fee
  after insert or update of data on public.pickle_club_state
  for each row execute function public.pickle_sync_club_fee();

-- Fill in existing clubs now.
update public.pickle_clubs c
set member_fee = f.member_fee,
    guest_fee = f.guest_fee
from public.pickle_club_state s
cross join lateral public.pickle_club_fees_from(s.data) as f
where s.club_id = c.id
  and (c.member_fee, c.guest_fee) is distinct from (f.member_fee, f.guest_fee);
