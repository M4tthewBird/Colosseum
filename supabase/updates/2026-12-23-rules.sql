-- Run in the SQL editor after the 2026-11-27 updates (safe to run again).
-- Tighter rules found in the review of 2026-12-23. Nothing in the app waits for it: the app works
-- before and after. What it closes, most important first:
--   1. becoming someone's friend without their consent, and so reading their workouts;
--   2. the same hours at the gym paid in more than once;
--   3. deleting a gym that others train at, with all their visits;
--   4. likes and comments on workouts one cannot see;
--   5. a set of 0 reps topping the leaderboards;
--   6. workouts from before someone joined a ludus counting in its war.
-- supabase/tests/rules.test.ts checks each of them.

-- ───────────── Friends ─────────────
-- Accepting a request may change its status and nothing else. The rule alone let the person asked
-- also rewrite who had asked, and so become the friend of someone who never agreed (and read
-- their workouts).
revoke update on public.friendships from anon, authenticated;
grant update (status) on public.friendships to authenticated;

-- ───────────── Likes and comments on workouts ─────────────
-- Only on workouts you can see, like on the Forum.
drop policy if exists "likes write" on public.session_likes;
create policy "likes write" on public.session_likes for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (
    select 1 from public.workout_sessions s where s.id = session_id and public.can_view_user(s.user_id)));
drop policy if exists "comments write" on public.session_comments;
create policy "comments write" on public.session_comments for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (
    select 1 from public.workout_sessions s where s.id = session_id and public.can_view_user(s.user_id)));

-- ───────────── Gyms ─────────────
-- Deleting a gym takes everyone's visits, check-ins and wars with it, so whoever added it can only
-- take it back while nobody else uses it.
create or replace function public.gym_has_others(p_gym uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where home_gym_id = p_gym and id <> auth.uid())
      or exists (select 1 from gym_visits where gym_id = p_gym and user_id <> auth.uid())
      or exists (select 1 from gym_checkins where gym_id = p_gym and user_id <> auth.uid());
$$;
revoke execute on function public.gym_has_others(uuid) from public, anon;
grant execute on function public.gym_has_others(uuid) to authenticated;
drop policy if exists "gyms delete" on public.gyms;
create policy "gyms delete" on public.gyms for delete to authenticated
  using (created_by = auth.uid() and not public.gym_has_others(id));

-- "brno " and "Brno" are one city on the map, as they already are in Bellum.
create or replace function public.city_key(p_city text) returns text
language sql immutable as $$ select lower(trim(p_city)); $$;

create or replace function public.city_map(p_city text)
returns table (id uuid, name text, lat float8, lng float8, level int, members int, strength int,
               territories int, held_by uuid, treasury int, palisade int, at_war boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.name, g.lat, g.lng,
         coalesce((select sum(case when b.target_level is not null and b.ready_at <= now() then b.target_level else b.level end)
                   from buildings b where b.owner_kind = 'gym' and b.owner_id = g.id), 0)::int,
         (select count(*) from profiles p where p.home_gym_id = g.id)::int,
         coalesce((select sum(m.workouts * 20 + m.power) from tribe_members(g.id, now()) m where m.workouts > 0), 0)::int,
         (select count(*) from gyms o where city_key(o.city) = city_key(g.city)
            and coalesce((select t.held_by from territories t where t.gym_id = o.id), o.id) = g.id)::int,
         (select t.held_by from territories t where t.gym_id = g.id),
         coalesce((select minutes from treasuries where owner_kind = 'gym' and owner_id = g.id), 0),
         working_level('gym', g.id, 'palisade'),
         exists (select 1 from tribe_wars w where w.settled_at is null and g.id in (w.attacker_gym, w.defender_gym))
  from gyms g where city_key(g.city) = city_key(p_city);
$$;

create or replace function public.declare_tribe_war(p_target uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  mine uuid;
  is_revenge boolean;
  war_id uuid;
  a_active int;
  d_active int;
begin
  select home_gym_id into mine from profiles where id = auth.uid();
  if mine is null then raise exception 'Choose your home gym first'; end if;
  if mine = p_target then raise exception 'That is your own tribe'; end if;
  if (select city_key(city) from gyms where id = mine)
     is distinct from (select city_key(city) from gyms where id = p_target) then
    raise exception 'You can attack only tribes in your city';
  end if;
  if user_level(auth.uid()) < 5 then raise exception 'Attacks open at level 5 (Gladiator)'; end if;
  perform settle_tribe_war(w.id) from tribe_wars w
    where w.settled_at is null and w.ends_at <= now()
      and (mine in (w.attacker_gym, w.defender_gym) or p_target in (w.attacker_gym, w.defender_gym));
  if exists (select 1 from tribe_wars where settled_at is null
             and (mine in (attacker_gym, defender_gym) or p_target in (attacker_gym, defender_gym))) then
    raise exception 'One of the tribes is at war already';
  end if;
  -- Revenge: they beat our defence in the last 24 hours.
  is_revenge := exists (select 1 from tribe_wars where attacker_gym = p_target and defender_gym = mine
                        and winner_gym = p_target and ends_at > now() - interval '24 hours');
  if not is_revenge and exists (
      select 1 from tribe_wars where declared_at > now() - interval '7 days'
      and ((attacker_gym = mine and defender_gym = p_target) or (attacker_gym = p_target and defender_gym = mine))) then
    raise exception 'You fought them this week already';
  end if;
  select count(*) filter (where workouts > 0) into a_active from tribe_members(mine, now());
  select count(*) filter (where workouts > 0) into d_active from tribe_members(p_target, now());
  if a_active < 3 then raise exception 'Your tribe needs 3 members who trained at the gym in the last 14 days'; end if;
  if d_active < 3 then raise exception 'They have fewer than 3 active members'; end if;
  if not is_revenge then perform spend_hours('gym', mine, 240); end if;
  insert into tribe_wars (attacker_gym, defender_gym, declared_by, starts_at, ends_at, revenge,
                          attacker_active, defender_active, attacker_gear, defender_gear, defender_palisade)
  values (mine, p_target, auth.uid(), now() + interval '24 hours', now() + interval '96 hours', is_revenge,
          a_active, d_active, tribe_gear_bonus(mine, now()), tribe_gear_bonus(p_target, now()),
          working_level('gym', p_target, 'palisade'))
  returning id into war_id;
  return war_id;
end;
$$;

-- ───────────── Sets of 0 reps ─────────────
-- A failed attempt is not a lift: 200 kg × 0 used to count as a 200 kg best.
create or replace view public.exercise_bests with (security_invoker = true) as
select s.user_id, e.exercise_id,
       max(e.weight_kg) as best_weight_kg,
       max(case when e.reps <= 1 then e.weight_kg else e.weight_kg * (1 + e.reps / 30.0) end) as best_e1rm_kg
from public.set_entries e
join public.workout_sessions s on s.id = e.session_id
where e.done and not e.warmup and e.reps > 0 and s.finished_at is not null
group by s.user_id, e.exercise_id;

create or replace function public.get_leaderboard(p_scope text, p_metric text, p_period text, p_tz text default 'UTC')
returns table (rank bigint, user_id uuid, username text, display_name text, avatar_url text, value numeric)
language sql stable security definer set search_path = public as $$
  with me as (select id, home_gym_id, global_ranking from profiles where id = auth.uid()),
  metric as (
    select p_metric like 'dots:%' as dots,
           case when p_metric like 'dots:%' then substr(p_metric, 6) else p_metric end as key
  ),
  members as (
    select p.id from profiles p, me
    where (p_scope <> 'global' and p.id = me.id)
       or (p_scope = 'friends' and is_friend(me.id, p.id))
       or (p_scope = 'gym' and p.home_gym_id is not null and p.home_gym_id = me.home_gym_id)
       or (p_scope = 'global' and me.global_ranking and p.global_ranking)
  ),
  since as (
    select case p_period
      when 'week'  then date_trunc('week', now() at time zone p_tz) at time zone p_tz
      when 'month' then date_trunc('month', now() at time zone p_tz) at time zone p_tz
      else '-infinity'::timestamptz end as t
  ),
  sets as (
    select s.user_id, s.id as session_id, e.exercise_id, e.weight_kg, e.reps,
           coalesce(e.left_reps + e.right_reps, e.reps) as work_reps  -- both sides of a per-side set
    from set_entries e join workout_sessions s on s.id = e.session_id, since
    where e.done and not e.warmup and e.reps > 0 and s.finished_at is not null and s.started_at >= since.t
      and s.user_id in (select id from members)
  ),
  runs as (
    select s.user_id, s.kind, s.distance_m, s.duration_s
    from workout_sessions s, since
    where s.kind in ('run','ride','swim') and session_counts(s) and s.started_at >= since.t
      and s.user_id in (select id from members)
  ),
  together as (
    select u.user_id, count(*)::numeric as value
    from (select t.owner_id as user_id, t.confirmed_at from trained_together t
          union all select t.user_id, t.confirmed_at from trained_together t) u, since
    where u.confirmed_at >= since.t and u.user_id in (select id from members)
    group by u.user_id
  ),
  vals as (
    select user_id,
      case
        when (select key from metric) = 'volume' then sum(weight_kg * work_reps)
        else max(case when exercise_id::text = (select key from metric)
                      then case when reps <= 1 then weight_kg else weight_kg * (1 + reps / 30.0) end end)
      end as value
    from sets
    where (select key from metric) not in ('together','workouts','run_5k','run_10k','vdot','run_km',
                                           'ride_40k','ride_km','swim_1500','swim_km')
    group by user_id
    union all
    select u.user_id, count(distinct u.session_id)::numeric
    from (select user_id, session_id from sets
          union all select s.user_id, s.id from workout_sessions s, since
          where s.kind in ('run','ride','swim') and session_counts(s) and s.started_at >= since.t
            and s.user_id in (select id from members)) u
    where (select key from metric) = 'workouts'
    group by u.user_id
    union all
    select r.user_id,
      case (select key from metric)
        when 'run_km' then round(sum(r.distance_m) filter (where r.kind = 'run') / 1000.0, 1)
        when 'ride_km' then round(sum(r.distance_m) filter (where r.kind = 'ride') / 1000.0, 1)
        when 'swim_km' then round(sum(r.distance_m) filter (where r.kind = 'swim') / 1000.0, 1)
        when 'vdot' then max(vdot(r.distance_m, r.duration_s)) filter (where r.kind = 'run')
        when 'run_5k' then round(min(r.duration_s * 5000.0 / r.distance_m)
                                 filter (where r.kind = 'run' and r.distance_m between 5000 and 5250))
        when 'run_10k' then round(min(r.duration_s * 10000.0 / r.distance_m)
                                  filter (where r.kind = 'run' and r.distance_m between 10000 and 10500))
        when 'ride_40k' then round(min(r.duration_s * 40000.0 / r.distance_m)
                                   filter (where r.kind = 'ride' and r.distance_m between 40000 and 42000))
        when 'swim_1500' then round(min(r.duration_s * 1500.0 / r.distance_m)
                                    filter (where r.kind = 'swim' and r.distance_m between 1500 and 1575))
      end
    from runs r
    where (select key from metric) in ('run_5k','run_10k','vdot','run_km','ride_40k','ride_km','swim_1500','swim_km')
    group by r.user_id
    union all
    select t.user_id, t.value from together t where (select key from metric) = 'together'
  ),
  scored as (
    select v.user_id,
      case when (select dots from metric)
        then v.value * dots_coefficient(
          (select b.weight_kg from bodyweight_logs b where b.user_id = v.user_id
           order by b.logged_on desc limit 1),
          (select p.sex from profiles p where p.id = v.user_id))
        else v.value end as value
    from vals v
  )
  -- DOTS scores of others are ranked but not returned: next to the kg board they would give
  -- away bodyweight. The caller sees their own score. Times rank fastest first.
  select rank() over (order by case when (select key from metric) in ('run_5k','run_10k','ride_40k','swim_1500')
                                    then -v.value else v.value end desc nulls last),
         p.id, p.username, p.display_name, p.avatar_url,
         case when (select dots from metric) and p.id <> auth.uid() then null else round(v.value, 1) end
  from scored v join profiles p on p.id = v.user_id
  where v.value is not null
  order by 1
  limit 500;
$$;

-- ───────────── Hours ─────────────
create or replace function public.credit_visit(v public.gym_visits) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  mins int;
  lud uuid;
  home uuid;
begin
  if visit_status(v) <> 'verified' then return; end if;
  mins := floor(extract(epoch from (v.out_at - v.in_at)) / 60)::int;
  if mins <= 0 then return; end if;
  -- Nobody is at the gym twice at once: a visit that overlaps one already paid adds nothing.
  perform pg_advisory_xact_lock(hashtext('visits:' || v.user_id::text));
  if exists (
    select 1 from visit_credits c join gym_visits o on o.id = c.visit_id
    where c.user_id = v.user_id and o.id <> v.id and o.in_at < v.out_at and o.out_at > v.in_at
  ) then return; end if;
  select ludus_id into lud from ludus_members where user_id = v.user_id and joined_at <= v.in_at;
  select home_gym_id into home from profiles where id = v.user_id;
  if home is distinct from v.gym_id then home := null; end if;
  insert into visit_credits (visit_id, user_id, minutes, ludus_id, gym_id)
  values (v.id, v.user_id, mins, lud, home)
  on conflict (visit_id) do nothing;
  if not found then return; end if;
  insert into homes (user_id, minutes) values (v.user_id, mins)
  on conflict (user_id) do update set minutes = homes.minutes + excluded.minutes;
  if lud is not null then
    insert into treasuries (owner_kind, owner_id, minutes) values ('ludus', lud, mins)
    on conflict (owner_kind, owner_id) do update set minutes = treasuries.minutes + excluded.minutes;
  end if;
  if home is not null then
    insert into treasuries (owner_kind, owner_id, minutes) values ('gym', home, mins)
    on conflict (owner_kind, owner_id) do update set minutes = treasuries.minutes + excluded.minutes;
  end if;
end;
$$;

-- ───────────── Ludus wars ─────────────
-- A side's score is divided by who was active when the war began, so someone who joins halfway
-- brings the workouts from then on, not the ones before (like hours, GAME.md §5).
create or replace function public.war_points(p_ludus uuid, p_from timestamptz, p_to timestamptz) returns numeric
language sql stable security definer set search_path = public as $$
  with w as (
    select v.user_id, v.prs,
           row_number() over (partition by v.user_id, (v.started_at at time zone 'UTC')::date order by v.started_at) as n
    from verified_sessions(p_from, p_to) v
    join ludus_members m on m.user_id = v.user_id and m.ludus_id = p_ludus
      and m.joined_at <= v.started_at
  )
  select coalesce(sum(10 + 5 * prs + case when n = 1 then 5 else 0 end), 0) from w where n <= 2;
$$;

-- The laurels go to those who were in when the war ended (it can be settled days later).
create or replace function public.settle_war(p_war uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  w ludus_wars;
  s record;
  winner uuid;
  loser uuid;
  loot int;
  hit text;
begin
  select * into w from ludus_wars where id = p_war for update;
  if w.id is null or w.settled_at is not null or w.ends_at > now() then return; end if;
  select * into s from war_scores(p_war);
  if s.attacker_score > s.defender_score then winner := w.attacker_id; loser := w.defender_id;
  else winner := w.defender_id; loser := w.attacker_id; end if;
  loot := least(720, floor(coalesce((select minutes from treasuries where owner_kind = 'ludus' and owner_id = loser), 0) * 0.2))::int;
  if loot > 0 then
    update treasuries set minutes = minutes - loot where owner_kind = 'ludus' and owner_id = loser;
    insert into treasuries (owner_kind, owner_id, minutes) values ('ludus', winner, loot)
    on conflict (owner_kind, owner_id) do update set minutes = treasuries.minutes + loot;
  end if;
  perform settle_buildings('ludus', loser);
  select building into hit from buildings
  where owner_kind = 'ludus' and owner_id = loser and level > 0 and not damaged
  order by level desc, building limit 1;
  if hit is not null then
    update buildings set damaged = true where owner_kind = 'ludus' and owner_id = loser and building = hit;
  end if;
  insert into laurel_awards (user_id, season, amount, reason, ref_id)
  select m.user_id, to_char(w.ends_at, 'YYYY-MM'), 30, 'war', w.id::text
  from ludus_members m where m.ludus_id = winner and m.joined_at <= w.ends_at
  on conflict do nothing;
  update ludus_wars set attacker_score = s.attacker_score, defender_score = s.defender_score,
    winner_id = winner, spoils = null, spoils_minutes = loot, damaged_building = hit, settled_at = now()
  where id = p_war;
  perform apply_war_gloria(p_war);
end;
$$;

-- ───────────── What is left behind ─────────────
-- Grids, treasuries and buildings are kept by the id of their owner, without a link to it.
create or replace function public.owner_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from ground_pieces where owner_kind = tg_argv[0] and owner_id = old.id;
  if tg_argv[0] = 'gym' then
    delete from treasuries where owner_kind = 'gym' and owner_id = old.id;
    delete from buildings where owner_kind = 'gym' and owner_id = old.id;
  end if;
  return old;
end;
$$;
drop trigger if exists home_gone on public.profiles;
create trigger home_gone after delete on public.profiles
  for each row execute function public.owner_gone('home');
drop trigger if exists gym_gone on public.gyms;
create trigger gym_gone after delete on public.gyms
  for each row execute function public.owner_gone('gym');
delete from public.ground_pieces g where g.owner_kind = 'home'
  and not exists (select 1 from public.profiles p where p.id = g.owner_id);
