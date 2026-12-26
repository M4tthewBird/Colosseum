/**
 * Server data for the social features (friends, Arena, gym, feed). Online only, via react-query.
 * In demo mode every call is answered from src/dev/seed.ts plus the local user's own data.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  DEMO_CHALLENGE,
  DEMO_COMMENTS,
  DEMO_FEED,
  DEMO_FRIEND_PRS,
  DEMO_GYM_MEMBERS,
  DEMO_GYMS,
  DEMO_STATS,
  DEMO_TOGETHER_COUNTS,
  DEMO_TRAINING_NOW,
  DEMO_USERS,
  demoUser,
  DEMO_CARDIO,
  DEMO_RUNS,
} from '@/dev/seed';
import { demoTogetherCount } from '@/features/together/api';
import { addDays, startOfMonth, startOfWeek, toLocalDate } from '@/lib/dates';
import { dotsCoefficient, e1rm, volume } from '@/lib/formulas';
import { cardioMetricValue, isCardioMetric, isCardioTimeMetric } from '@/lib/cardio';
import { everyRow, likeText, orValue } from '@/lib/rows';
import { finished } from '@/lib/stats';
import { isDemo, supabase } from '@/lib/supabase';
import type { Gym, PublicUser, Session, SetEntry } from '@/lib/types';
import { useData } from '@/stores/data';
import type { ArenaPeriod } from '@/stores/prefs';

const PUBLIC_COLS = 'id,username,display_name,avatar_url,home_gym_id';

function me(): string {
  return useData.getState().userId;
}

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60000).toISOString();

// ───────────── Demo state (in memory) ─────────────
const demo = {
  friends: new Set(['tomas', 'adam', 'jakub', 'ondrej', 'filip', 'lukas']),
  incoming: new Set(['petr']),
  outgoing: new Set<string>(),
  liked: new Set<string>(['demo-feed-0']),
  comments: new Map<string, { id: string; user: PublicUser; body: string; created_at: string }[]>(),
  checkedInAt: null as number | null,
  // Cancelled in this session: null. The sample challenge counts as yours, so it can be tried.
  challenge: {
    title: DEMO_CHALLENGE.title,
    target: DEMO_CHALLENGE.target,
    daysLeft: DEMO_CHALLENGE.daysLeft,
    exerciseIds: null,
  } as { title: string; target: number; daysLeft: number; exerciseIds: string[] | null } | null,
  gyms: [...DEMO_GYMS],
};

// ───────────── Friends ─────────────

export interface FriendsData {
  friends: PublicUser[];
  incoming: PublicUser[];
  outgoing: PublicUser[];
}

export function useFriends() {
  return useQuery({
    queryKey: ['friends', me()],
    queryFn: async (): Promise<FriendsData> => {
      if (isDemo) {
        const pick = (s: Set<string>) => DEMO_USERS.filter((u) => s.has(u.username));
        return {
          friends: pick(demo.friends),
          incoming: pick(demo.incoming),
          outgoing: pick(demo.outgoing),
        };
      }
      const uid = me();
      const rows = check(
        await supabase
          .from('friendships')
          .select(
            `requester_id, addressee_id, status,
             requester:profiles!friendships_requester_id_fkey(${PUBLIC_COLS}),
             addressee:profiles!friendships_addressee_id_fkey(${PUBLIC_COLS})`,
          )
          .or(`requester_id.eq.${uid},addressee_id.eq.${uid}`),
      ) as unknown as {
        requester_id: string;
        status: string;
        requester: PublicUser;
        addressee: PublicUser;
      }[];
      const out: FriendsData = { friends: [], incoming: [], outgoing: [] };
      for (const r of rows) {
        const mine = r.requester_id === uid;
        const other = mine ? r.addressee : r.requester;
        if (r.status === 'accepted') out.friends.push(other);
        else if (mine) out.outgoing.push(other);
        else out.incoming.push(other);
      }
      out.friends.sort((a, b) => a.display_name.localeCompare(b.display_name));
      return out;
    },
  });
}

export async function searchUsers(q: string): Promise<PublicUser[]> {
  const term = q.trim().toLowerCase().replace(/^@/, '');
  if (term.length < 2) return [];
  if (isDemo) return DEMO_USERS.filter((u) => u.username.includes(term));
  return check(
    await supabase
      .from('profiles')
      .select(PUBLIC_COLS)
      .ilike('username', `%${likeText(term)}%`)
      .neq('id', me())
      .limit(20),
  ) as PublicUser[];
}

/** The user with exactly this username (from a friend link), or null. */
export async function userByUsername(username: string): Promise<PublicUser | null> {
  const name = username.trim().toLowerCase().replace(/^@/, '');
  if (isDemo) return DEMO_USERS.find((u) => u.username === name) ?? null;
  return check(
    await supabase.from('profiles').select(PUBLIC_COLS).eq('username', name).maybeSingle(),
  ) as PublicUser | null;
}

type FriendAction = 'request' | 'accept' | 'decline' | 'remove';

async function friendAction(action: FriendAction, other: PublicUser) {
  if (isDemo) {
    const u = other.username;
    if (action === 'request') demo.outgoing.add(u);
    if (action === 'accept') {
      demo.incoming.delete(u);
      demo.friends.add(u);
    }
    if (action === 'decline') {
      demo.incoming.delete(u);
      demo.outgoing.delete(u);
    }
    if (action === 'remove') demo.friends.delete(u);
    return;
  }
  const uid = me();
  const accept = async () =>
    check(
      await supabase
        .from('friendships')
        .update({ status: 'accepted' })
        .eq('requester_id', other.id)
        .eq('addressee_id', uid)
        .select('requester_id'),
    );
  if (action === 'request') {
    // They asked meanwhile (this list was older): that makes us friends, not a second request.
    if ((await accept()).length > 0) return;
    check(await supabase.from('friendships').insert({ requester_id: uid, addressee_id: other.id }));
  } else if (action === 'accept') {
    // Taken back meanwhile: no row changes and nothing says so.
    if ((await accept()).length === 0) throw new Error('This request is gone');
  } else {
    check(
      await supabase
        .from('friendships')
        .delete()
        .or(
          `and(requester_id.eq.${uid},addressee_id.eq.${other.id}),and(requester_id.eq.${other.id},addressee_id.eq.${uid})`,
        ),
    );
  }
}

export function useFriendAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ action, user }: { action: FriendAction; user: PublicUser }) =>
      friendAction(action, user),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['friends'] });
      void qc.invalidateQueries({ queryKey: ['leaderboard'] });
      void qc.invalidateQueries({ queryKey: ['friends-prs'] });
      void qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}

// ───────────── Leaderboard ─────────────

export interface RankRow {
  rank: number;
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  /** Null for other people's DOTS scores: ranked, but the score is not shown (see schema.sql). */
  value: number | null;
}

/** Resolves 'name:Bench Press' to the built-in exercise id. */
export function resolveMetric(metric: string): string {
  if (!metric.startsWith('name:')) return metric;
  const name = metric.slice(5).toLowerCase();
  const ex = Object.values(useData.getState().exercises).find(
    (e) => !e.created_by && e.name.toLowerCase() === name,
  );
  return ex?.id ?? metric;
}

function periodStart(period: ArenaPeriod, now = new Date()): Date | null {
  if (period === 'week') return startOfWeek(now);
  if (period === 'month') return startOfMonth(now);
  return null;
}

/** My own value computed from local data (used in demo mode). */
function myValue(metric: string, period: ArenaPeriod): number | null {
  const since = periodStart(period);
  const sessions = finished(Object.values(useData.getState().sessions)).filter(
    (s) => !since || new Date(s.started_at) >= since,
  );
  if (metric === 'volume') return sessions.reduce((sum, s) => sum + volume(s.sets), 0);
  if (metric === 'workouts') return sessions.length;
  if (metric === 'together') return demoTogetherCount() || null;
  if (isCardioMetric(metric)) return cardioMetricValue(metric, sessions);
  let best = 0;
  for (const s of sessions)
    for (const x of s.sets)
      if (x.done && x.exercise_id === metric) best = Math.max(best, e1rm(x.weight_kg, x.reps));
  return best > 0 ? Math.round(best * 10) / 10 : null;
}

/** True when the metric is a lift (ranked by e1RM), not a count of volume or workouts or a run. */
export function isLiftMetric(metric: string): boolean {
  return (
    metric !== 'volume' && metric !== 'workouts' && metric !== 'together' && !isCardioMetric(metric)
  );
}

/** My latest bodyweight-adjusted factor, or null when sex or bodyweight is missing. */
export function myDotsCoefficient(): number | null {
  const { profile, bodyweights } = useData.getState();
  const latest = Object.values(bodyweights).sort((a, b) =>
    b.logged_on.localeCompare(a.logged_on),
  )[0];
  return dotsCoefficient(latest?.weight_kg ?? null, profile?.sex ?? null);
}

/**
 * Leaderboard rows. With `dots`, lifts are ranked by e1RM × DOTS coefficient; the server reads
 * bodyweight only to compute the score and never returns it.
 */
export function useLeaderboard(
  scope: 'friends' | 'gym' | 'global',
  metric: string,
  period: ArenaPeriod,
  dots = false,
) {
  const lift = resolveMetric(metric);
  const resolved = dots && isLiftMetric(lift) ? `dots:${lift}` : lift;
  return useQuery({
    queryKey: ['leaderboard', me(), scope, resolved, period],
    queryFn: async (): Promise<RankRow[]> => {
      if (isDemo) return demoLeaderboard(resolved, period, scope === 'global');
      const rows = check(
        await supabase.rpc('get_leaderboard', {
          p_scope: scope,
          p_metric: resolved,
          p_period: period,
          p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        }),
      ) as RankRow[];
      return rows.map((r) => ({
        ...r,
        rank: Number(r.rank),
        value: r.value == null ? null : Number(r.value),
      }));
    },
  });
}

function demoLeaderboard(key: string, period: ArenaPeriod, global = false): RankRow[] {
  if (global && !useData.getState().profile?.global_ranking) return [];
  const dots = key.startsWith('dots:');
  const metric = dots ? key.slice(5) : key;
  const exName = Object.values(useData.getState().exercises).find((e) => e.id === metric)?.name;
  const scale = period === 'week' ? 1 : period === 'month' ? 4.2 : 40;
  const rows: Omit<RankRow, 'rank'>[] = [];
  for (const u of DEMO_USERS.filter((x) => global || demo.friends.has(x.username))) {
    const st = DEMO_STATS[u.username];
    let value: number | null = null;
    if (metric === 'volume') value = st.weekVolume * scale;
    else if (metric === 'workouts') value = Math.round(st.workouts * scale);
    else if (metric === 'together') value = DEMO_TOGETHER_COUNTS[u.username] ?? null;
    else if (metric.startsWith('ride_') || metric.startsWith('swim_')) {
      const c = DEMO_CARDIO[u.username];
      if (c)
        value =
          metric === 'ride_40k'
            ? c.ride40k
            : metric === 'swim_1500'
              ? c.swim1500
              : (metric === 'ride_km' ? c.rideKm : c.swimKm) * scale || null;
    } else if (isCardioMetric(metric)) {
      const r = DEMO_RUNS[u.username];
      if (r)
        value =
          metric === 'run_5k'
            ? r.fiveK
            : metric === 'run_10k'
              ? r.tenK
              : metric === 'vdot'
                ? r.vdot
                : r.weekKm * scale;
    } else if (exName === 'Bench Press') value = st.bench;
    else if (exName === 'Squat') value = st.squat;
    else if (exName === 'Deadlift') value = st.deadlift;
    if (value != null && dots) value = value * dotsCoefficient(st.bodyweight, 'male')!;
    if (value != null)
      rows.push({
        user_id: u.id,
        username: u.username,
        display_name: u.display_name,
        avatar_url: null,
        value,
      });
  }
  const p = useData.getState().profile;
  const raw = myValue(metric, period);
  const k = dots ? myDotsCoefficient() : 1;
  const mine = raw != null && k != null ? raw * k : null;
  if (p && mine != null) {
    rows.push({
      user_id: p.id,
      username: p.username,
      display_name: p.display_name,
      avatar_url: p.avatar_url,
      value: mine,
    });
  }
  if (isCardioTimeMetric(metric)) rows.sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
  else rows.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  return rows.map((r, i) => ({
    ...r,
    rank: i + 1,
    value: dots && r.user_id !== p?.id ? null : r.value,
  }));
}

// ───────────── Friends' PRs ─────────────

export interface FriendPr {
  user: PublicUser;
  exercise: string;
  weight: number;
  reps: number;
  at: string;
}

export function useFriendsPrs() {
  return useQuery({
    queryKey: ['friends-prs', me()],
    queryFn: async (): Promise<FriendPr[]> => {
      if (isDemo) {
        return DEMO_FRIEND_PRS.filter((p) => demo.friends.has(p.user)).map((p) => ({
          user: demoUser(p.user),
          exercise: p.lift,
          weight: p.weight,
          reps: p.reps,
          at: minutesAgo(p.minutesAgo),
        }));
      }
      const rows = check(await supabase.rpc('friends_prs', { p_limit: 5 })) as {
        user_id: string;
        username: string;
        display_name: string;
        avatar_url: string | null;
        exercise_name: string;
        weight_kg: number;
        reps: number;
        finished_at: string;
      }[];
      return rows.map((r) => ({
        user: {
          id: r.user_id,
          username: r.username,
          display_name: r.display_name,
          avatar_url: r.avatar_url,
        },
        exercise: r.exercise_name,
        weight: Number(r.weight_kg),
        reps: r.reps,
        at: r.finished_at,
      }));
    },
  });
}

// ───────────── Gyms ─────────────

export async function searchGyms(q: string): Promise<Gym[]> {
  const term = q.trim();
  if (isDemo) return demo.gyms.filter((g) => g.name.toLowerCase().includes(term.toLowerCase()));
  let query = supabase.from('gyms').select('id,name,city').order('name').limit(30);
  if (term) {
    const like = orValue(`%${likeText(term)}%`);
    query = query.or(`name.ilike.${like},city.ilike.${like}`);
  }
  return check(await query) as Gym[];
}

/** Cities already used by gyms, for the "Add new gym" city suggestions. */
export function useGymCities(enabled: boolean) {
  return useQuery({
    queryKey: ['gym-cities'],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<string[]> => {
      if (isDemo) return demo.gyms.map((g) => g.city).filter((c): c is string => !!c);
      const rows = check(
        await supabase.from('gyms').select('city').not('city', 'is', null).limit(2000),
      ) as { city: string }[];
      return [...new Set(rows.map((r) => r.city.trim()).filter(Boolean))];
    },
  });
}

export async function createGym(name: string, city: string): Promise<Gym> {
  if (isDemo) {
    const g = { id: `demo-gym-${Date.now()}`, name, city: city || null };
    demo.gyms.push(g);
    return g;
  }
  return check(
    await supabase
      .from('gyms')
      .insert({ name: name.trim(), city: city.trim() || null, created_by: me() })
      .select('id,name,city')
      .single(),
  ) as Gym;
}

export function useGym(gymId: string | null | undefined) {
  return useQuery({
    queryKey: ['gym', gymId],
    enabled: !!gymId,
    queryFn: async (): Promise<{ gym: Gym | null; members: number }> => {
      if (isDemo)
        return { gym: demo.gyms.find((g) => g.id === gymId) ?? null, members: DEMO_GYM_MEMBERS };
      const [gym, members] = await Promise.all([
        supabase.from('gyms').select('id,name,city').eq('id', gymId!).maybeSingle(),
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
          .eq('home_gym_id', gymId!),
      ]);
      return { gym: check(gym) as Gym | null, members: members.count ?? 0 };
    },
  });
}

export function useTrainingNow(gymId: string | null | undefined) {
  return useQuery({
    queryKey: ['training-now', gymId],
    enabled: !!gymId,
    refetchInterval: 60000,
    queryFn: async (): Promise<PublicUser[]> => {
      if (isDemo) {
        const list = DEMO_TRAINING_NOW.map(demoUser) as PublicUser[];
        const p = useData.getState().profile;
        if (demo.checkedInAt && p) list.unshift(p);
        return list;
      }
      return check(await supabase.rpc('gym_training_now')) as PublicUser[];
    },
  });
}

export function useMyCheckin() {
  return useQuery({
    queryKey: ['my-checkin', me()],
    queryFn: async (): Promise<string | null> => {
      if (isDemo) return demo.checkedInAt ? new Date(demo.checkedInAt).toISOString() : null;
      const since = new Date(Date.now() - 2 * 3600000).toISOString();
      const rows = check(
        await supabase
          .from('gym_checkins')
          .select('checked_in_at')
          .eq('user_id', me())
          .gte('checked_in_at', since)
          .order('checked_in_at', { ascending: false })
          .limit(1),
      ) as { checked_in_at: string }[];
      return rows[0]?.checked_in_at ?? null;
    },
  });
}

/** Checks in at the home gym for 2 hours (the database accepts only the home gym). */
export async function checkIn(gymId: string): Promise<void> {
  if (isDemo) {
    demo.checkedInAt = Date.now();
    return;
  }
  check(await supabase.from('gym_checkins').insert({ user_id: me(), gym_id: gymId }));
}

export function useCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: checkIn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['my-checkin'] });
      void qc.invalidateQueries({ queryKey: ['training-now'] });
    },
  });
}

export interface Challenge {
  id: string;
  title: string;
  target: number;
  ends_on: string;
  gymTotal: number;
  myTotal: number;
  /** Whoever started it can change or cancel it. */
  mine: boolean;
  /** A repetitions challenge: the exercises that count. */
  exerciseIds: string[];
}

export function useChallenge(gymId: string | null | undefined) {
  return useQuery({
    queryKey: ['challenge', gymId],
    enabled: !!gymId,
    queryFn: async (): Promise<Challenge | null> => {
      if (isDemo) {
        if (!demo.challenge) return null;
        return {
          id: 'demo-challenge',
          title: demo.challenge.title,
          target: demo.challenge.target,
          ends_on: toLocalDate(addDays(new Date(), demo.challenge.daysLeft)),
          gymTotal: DEMO_CHALLENGE.gymTotal,
          myTotal: DEMO_CHALLENGE.myTotal,
          mine: true,
          exerciseIds:
            demo.challenge.exerciseIds ??
            Object.values(useData.getState().exercises)
              .filter((e) => e.name === DEMO_CHALLENGE.exercise)
              .map((e) => e.id),
        };
      }
      const today = toLocalDate(new Date());
      const rows = check(
        await supabase
          .from('gym_challenges')
          // Every column: exercise_ids only exists once the update has run on the database.
          .select('*')
          .eq('gym_id', gymId!)
          .lte('starts_on', today)
          .gte('ends_on', today)
          .order('ends_on')
          .limit(1),
      ) as {
        id: string;
        title: string;
        target: number;
        ends_on: string;
        created_by: string | null;
        exercise_id?: string | null;
        exercise_ids?: string[];
      }[];
      const c = rows[0];
      if (!c) return null;
      const prog = check(await supabase.rpc('gym_challenge_progress', { p_challenge: c.id })) as {
        gym_total: number;
        my_total: number;
      }[];
      return {
        id: c.id,
        title: c.title,
        ends_on: c.ends_on,
        mine: c.created_by === me(),
        exerciseIds: c.exercise_ids?.length ? c.exercise_ids : c.exercise_id ? [c.exercise_id] : [],
        target: Number(c.target),
        gymTotal: Number(prog[0]?.gym_total ?? 0),
        myTotal: Number(prog[0]?.my_total ?? 0),
      };
    },
  });
}

export interface NewChallenge {
  title: string;
  metric: 'reps' | 'volume' | 'workouts';
  /** The exercises that count, for metric 'reps'. */
  exercise_ids: string[];
  target: number;
  days: number;
}

export function useCreateChallenge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ gymId, c }: { gymId: string; c: NewChallenge }) => {
      if (isDemo) {
        demo.challenge = {
          title: c.title,
          target: c.target,
          daysLeft: c.days,
          exerciseIds: c.exercise_ids,
        };
        return;
      }
      const start = new Date();
      check(
        await supabase.from('gym_challenges').insert({
          gym_id: gymId,
          title: c.title,
          metric: c.metric,
          exercise_id: c.exercise_ids[0] ?? null,
          exercise_ids: c.exercise_ids,
          target: c.target,
          starts_on: toLocalDate(start),
          ends_on: toLocalDate(addDays(start, c.days)),
          created_by: me(),
        }),
      );
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['challenge'] }),
  });
}

export interface ChallengeChanges {
  title: string;
  target: number;
  daysLeft: number;
}

/** What is measured stays fixed: changing it would turn everyone's progress into something else. */
export function useUpdateChallenge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: ChallengeChanges }) => {
      if (isDemo) {
        demo.challenge = { exerciseIds: demo.challenge?.exerciseIds ?? null, ...changes };
        return;
      }
      const rows = check(
        await supabase
          .from('gym_challenges')
          .update({
            title: changes.title,
            target: changes.target,
            ends_on: toLocalDate(addDays(new Date(), changes.daysLeft)),
          })
          .eq('id', id)
          .select('id'),
      ) as { id: string }[];
      // A row the rules refuse comes back as no rows, not as an error.
      if (rows.length === 0) throw new Error('Could not change the challenge.');
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['challenge'] }),
  });
}

export function useCancelChallenge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (isDemo) {
        demo.challenge = null;
        return;
      }
      const rows = check(
        await supabase.from('gym_challenges').delete().eq('id', id).select('id'),
      ) as { id: string }[];
      if (rows.length === 0) throw new Error('Could not cancel the challenge.');
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['challenge'] }),
  });
}

// ───────────── Feed ─────────────

export interface FeedItem {
  id: string;
  user: PublicUser;
  name: string;
  started_at: string;
  finished_at: string;
  volume_kg: number;
  pr_count: number;
  /** Cardio: what it was, and distance and time instead of volume. */
  kind?: 'lift' | 'run' | 'ride' | 'swim';
  distance_m?: number | null;
  duration_s?: number | null;
  likes: number;
  liked: boolean;
  comments: number;
}

export function useFeed() {
  return useQuery({
    queryKey: ['feed', me()],
    queryFn: async (): Promise<FeedItem[]> => {
      if (isDemo) {
        return DEMO_FEED.map((f, i) => {
          const id = `demo-feed-${i}`;
          const liked = demo.liked.has(id);
          const fin = minutesAgo(f.minutesAgo);
          return {
            id,
            user: demoUser(f.user),
            name: f.workout,
            started_at: new Date(new Date(fin).getTime() - f.duration * 60000).toISOString(),
            finished_at: fin,
            volume_kg: f.volume,
            pr_count: f.prs,
            likes: f.likes + (liked ? 1 : 0),
            liked,
            comments: f.comments + (demo.comments.get(id)?.length ?? 0),
          };
        });
      }
      const uid = me();
      const rows = check(
        await supabase
          .from('workout_sessions')
          .select(
            // * so the run columns come along once 2026-11-14-running.sql has run.
            `*, profiles!workout_sessions_user_id_fkey(${PUBLIC_COLS}), session_likes(count), session_comments(count)`,
          )
          .not('finished_at', 'is', null)
          .neq('user_id', uid)
          .order('finished_at', { ascending: false })
          .limit(30),
      ) as unknown as {
        id: string;
        name: string;
        started_at: string;
        finished_at: string;
        volume_kg: number;
        pr_count: number;
        kind?: string;
        distance_m?: number | null;
        duration_s?: number | null;
        profiles: PublicUser;
        session_likes: { count: number }[];
        session_comments: { count: number }[];
      }[];
      const ids = rows.map((r) => r.id);
      const mine = ids.length
        ? (check(
            await supabase
              .from('session_likes')
              .select('session_id')
              .eq('user_id', uid)
              .in('session_id', ids),
          ) as { session_id: string }[])
        : [];
      const liked = new Set(mine.map((m) => m.session_id));
      return rows.map((r) => ({
        id: r.id,
        user: r.profiles,
        name: r.name,
        started_at: r.started_at,
        finished_at: r.finished_at,
        volume_kg: Number(r.volume_kg),
        pr_count: r.pr_count,
        kind: (r.kind ?? 'lift') as FeedItem['kind'],
        distance_m: r.kind && r.kind !== 'lift' ? r.distance_m : null,
        duration_s: r.kind && r.kind !== 'lift' ? r.duration_s : null,
        likes: r.session_likes[0]?.count ?? 0,
        liked: liked.has(r.id),
        comments: r.session_comments[0]?.count ?? 0,
      }));
    },
  });
}

export function useToggleLike() {
  const qc = useQueryClient();
  return useMutation({
    // The heart is red at once; without a connection the like waits for it instead of failing.
    networkMode: 'online',
    mutationFn: async ({ sessionId, like }: { sessionId: string; like: boolean }) => {
      if (isDemo) {
        if (like) demo.liked.add(sessionId);
        else demo.liked.delete(sessionId);
        return;
      }
      if (like)
        check(
          await supabase.from('session_likes').upsert({ session_id: sessionId, user_id: me() }),
        );
      else
        check(
          await supabase
            .from('session_likes')
            .delete()
            .eq('session_id', sessionId)
            .eq('user_id', me()),
        );
    },
    onMutate: async ({ sessionId, like }) => {
      const key = ['feed', me()];
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<FeedItem[]>(key, (old) =>
        old?.map((f) =>
          f.id === sessionId ? { ...f, liked: like, likes: f.likes + (like ? 1 : -1) } : f,
        ),
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['feed'] }),
  });
}

export interface Comment {
  id: string;
  user: PublicUser;
  body: string;
  created_at: string;
}

export function useComments(sessionId: string | null) {
  return useQuery({
    queryKey: ['comments', sessionId],
    enabled: !!sessionId,
    queryFn: async (): Promise<Comment[]> => {
      if (isDemo) {
        const base = sessionId === 'demo-feed-0' ? DEMO_COMMENTS : [];
        return [
          ...base.map((c, i) => ({
            id: `c${i}`,
            user: demoUser(c.user),
            body: c.body,
            created_at: minutesAgo(c.minutesAgo),
          })),
          ...(demo.comments.get(sessionId!) ?? []),
        ];
      }
      const rows = check(
        await supabase
          .from('session_comments')
          .select(`id,body,created_at, profiles(${PUBLIC_COLS})`)
          .eq('session_id', sessionId!)
          .order('created_at'),
      ) as unknown as { id: string; body: string; created_at: string; profiles: PublicUser }[];
      return rows.map((r) => ({
        id: r.id,
        body: r.body,
        created_at: r.created_at,
        user: r.profiles,
      }));
    },
  });
}

export function useDeleteComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ sessionId, id }: { sessionId: string; id: string }) => {
      if (isDemo) {
        demo.comments.set(
          sessionId,
          (demo.comments.get(sessionId) ?? []).filter((c) => c.id !== id),
        );
        return;
      }
      check(await supabase.from('session_comments').delete().eq('id', id));
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['comments', v.sessionId] });
      void qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}

export function useAddComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ sessionId, body }: { sessionId: string; body: string }) => {
      if (isDemo) {
        const p = useData.getState().profile!;
        const list = demo.comments.get(sessionId) ?? [];
        list.push({ id: `${Date.now()}`, user: p, body, created_at: new Date().toISOString() });
        demo.comments.set(sessionId, list);
        return;
      }
      check(
        await supabase
          .from('session_comments')
          .insert({ session_id: sessionId, user_id: me(), body }),
      );
    },
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ['comments', v.sessionId] });
      void qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}

// ───────────── Other users ─────────────

export interface UserPage {
  user: PublicUser;
  gymName: string | null;
  relation: 'self' | 'friend' | 'incoming' | 'outgoing' | 'none';
  /** Finished sessions with sets (empty when their workouts are not visible to me). */
  sessions: Session[];
}

export function useUserPage(userId: string) {
  return useQuery({
    queryKey: ['user', userId],
    queryFn: async (): Promise<UserPage> => {
      if (isDemo) return demoUserPage(userId);
      const uid = me();
      const [profile, rel, sessions, sets] = await Promise.all([
        supabase.from('profiles').select(`${PUBLIC_COLS}, gyms(name)`).eq('id', userId).single(),
        supabase
          .from('friendships')
          .select('requester_id,status')
          .or(
            `and(requester_id.eq.${uid},addressee_id.eq.${userId}),and(requester_id.eq.${userId},addressee_id.eq.${uid})`,
          ),
        supabase
          .from('workout_sessions')
          .select('*')
          .eq('user_id', userId)
          .not('finished_at', 'is', null)
          .order('started_at', { ascending: false })
          .limit(200),
        everyRow<SetEntry & { workout_sessions?: unknown }>(
          () =>
            supabase
              .from('set_entries')
              .select('*, workout_sessions!inner(user_id,finished_at)')
              .eq('workout_sessions.user_id', userId)
              .eq('done', true)
              .not('workout_sessions.finished_at', 'is', null) as never,
        ),
      ]);
      const p = check(profile) as unknown as PublicUser & { gyms: { name: string } | null };
      const r = (check(rel) as { requester_id: string; status: string }[])[0];
      const relation: UserPage['relation'] =
        userId === uid
          ? 'self'
          : !r
            ? 'none'
            : r.status === 'accepted'
              ? 'friend'
              : r.requester_id === uid
                ? 'outgoing'
                : 'incoming';
      const bySession = new Map<string, SetEntry[]>();
      for (const s of sets) {
        const { workout_sessions: _w, ...row } = s;
        const list = bySession.get(row.session_id) ?? [];
        list.push({ ...row, weight_kg: Number(row.weight_kg) });
        bySession.set(row.session_id, list);
      }
      const list = (check(sessions) as Omit<Session, 'sets'>[]).map((s) => ({
        ...s,
        volume_kg: Number(s.volume_kg),
        sets: bySession.get(s.id) ?? [],
      }));
      const { gyms, ...user } = p;
      return { user, gymName: gyms?.name ?? null, relation, sessions: list };
    },
  });
}

function demoUserPage(userId: string): UserPage {
  const u = DEMO_USERS.find((x) => x.id === userId);
  const p = useData.getState().profile;
  if (!u && p && p.id === userId) {
    return {
      user: p,
      gymName: DEMO_GYMS[0].name,
      relation: 'self',
      sessions: finished(Object.values(useData.getState().sessions)),
    };
  }
  const user = u ?? DEMO_USERS[0];
  const relation = demo.friends.has(user.username)
    ? 'friend'
    : demo.incoming.has(user.username)
      ? 'incoming'
      : demo.outgoing.has(user.username)
        ? 'outgoing'
        : 'none';
  // Friends get a copy of my history scaled to their level, which is enough for a preview.
  const factor = (DEMO_STATS[user.username]?.bench ?? 100) / 100;
  const sessions =
    relation === 'friend'
      ? finished(Object.values(useData.getState().sessions))
          .slice(0, 40)
          .map((s) => ({
            ...s,
            id: `${user.username}-${s.id}`,
            user_id: user.id,
            sets: s.sets.map((x) => ({
              ...x,
              weight_kg: Math.round((x.weight_kg * factor) / 2.5) * 2.5,
            })),
          }))
      : [];
  return { user, gymName: DEMO_GYMS[0].name, relation, sessions };
}
