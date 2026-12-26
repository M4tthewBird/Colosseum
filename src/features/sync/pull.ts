/**
 * Loads the signed-in user's own data from Supabase into the local store. What changed on this
 * device and has not reached the server yet, or changed while this ran, keeps its local version
 * (last write wins; only the owner writes).
 */
import { chunks, everyRow } from '@/lib/rows';
import { isDemo, supabase } from '@/lib/supabase';
import type {
  BodyMeasurement,
  BodyweightLog,
  Exercise,
  ExercisePref,
  Profile,
  ProfilePrivate,
  Program,
  ProgramDay,
  ProgramExercise,
  Session,
  SetEntry,
} from '@/lib/types';
import { isWork } from '@/lib/warmups';
import { useData, type Snapshot } from '@/stores/data';
import { useQueue } from '@/stores/queue';

/** Up to this many workouts get their sets by id; past it, all sets come at once. */
const SESSIONS_BY_ID = 60;

/** Rows of a table that an old database may not have yet; any other error is a real one. */
async function optional<T>(rows: Promise<T[]>): Promise<T[]> {
  try {
    return await rows;
  } catch (e) {
    if (/does not exist|could not find the table/i.test(String(e))) return [];
    throw e;
  }
}

/** Built-in and own exercises. Falls back to no tier until the tier column exists. */
async function pullExercises(userId: string): Promise<Exercise[]> {
  const query = (cols: string) => () =>
    supabase
      .from('exercises')
      .select(cols)
      .or(`created_by.is.null,created_by.eq.${userId}`) as never;
  try {
    return await everyRow<Exercise>(query('id,name,muscles,image_key,created_by,tier'));
  } catch (e) {
    if (!/tier/.test(String(e))) throw e;
    return everyRow<Exercise>(query('id,name,muscles,image_key,created_by'));
  }
}

type SessionRow = Omit<Session, 'sets'>;

/**
 * The sets on this device are the ones on the server: nothing changed since (every change of a set
 * also stamps its workout) and none is missing (the workout knows how many it has).
 */
export function hasItsSets(local: Session | undefined, server: SessionRow): boolean {
  if (!local?.finished_at || !server.finished_at) return false;
  return (
    Date.parse(local.updated_at) === Date.parse(server.updated_at) &&
    local.sets.filter((x) => x.done && isWork(x)).length === server.set_count
  );
}

/**
 * The sets of these workouts. Sets are most of what an account holds, so opening the app reads
 * only those of workouts that are new or changed on another device; the first time, all of them.
 */
async function pullSets(userId: string, sessions: SessionRow[], total: number) {
  if (sessions.length === 0) return [];
  if (sessions.length > SESSIONS_BY_ID || sessions.length === total)
    return everyRow<SetEntry>(
      () =>
        supabase
          .from('set_entries')
          .select('*, workout_sessions!inner(user_id)')
          .eq('workout_sessions.user_id', userId) as never,
    );
  const ids = sessions.map((s) => s.id);
  const parts = await Promise.all(
    chunks(ids, 30).map((some) =>
      everyRow<SetEntry>(
        () => supabase.from('set_entries').select('*').in('session_id', some) as never,
      ),
    ),
  );
  return parts.flat();
}

const byOrder = (a: SetEntry, b: SetEntry) =>
  a.exercise_position - b.exercise_position || a.set_number - b.set_number;

const queuedNow = () => useQueue.getState().items;

export async function pullAll(userId: string): Promise<void> {
  if (isDemo) return;
  const before = useData.getState();
  const queuedBefore = queuedNow();
  const mine = (table: string, owner = 'user_id') =>
    supabase.from(table).select('*').eq(owner, userId);

  const sessionRows = everyRow<SessionRow>(() => mine('workout_sessions') as never);
  const [
    profileRows,
    privRows,
    exercises,
    programs,
    days,
    pexs,
    sessions,
    sets,
    bodyweights,
    measurements,
    exercisePrefs,
    ratings,
  ] = await Promise.all([
    everyRow<Profile>(() => mine('profiles', 'id') as never),
    everyRow<ProfilePrivate>(() => mine('profile_private') as never, 'user_id'),
    pullExercises(userId),
    everyRow<Omit<Program, 'days'>>(() => mine('programs', 'owner_id') as never),
    everyRow<ProgramDay & { program_id: string }>(
      () =>
        supabase
          .from('program_days')
          .select('*, programs!inner(owner_id)')
          .eq('programs.owner_id', userId) as never,
    ),
    everyRow<ProgramExercise & { program_day_id: string }>(
      () =>
        supabase
          .from('program_exercises')
          .select('*, program_days!inner(programs!inner(owner_id))')
          .eq('program_days.programs.owner_id', userId) as never,
    ),
    sessionRows,
    sessionRows.then((rows) =>
      pullSets(
        userId,
        rows.filter((s) => !hasItsSets(before.sessions[s.id], s)),
        rows.length,
      ),
    ),
    everyRow<BodyweightLog>(() => mine('bodyweight_logs') as never),
    everyRow<BodyMeasurement>(() => mine('body_measurements') as never),
    // Optional until 2026-10-11-feel-dropsets-forum.sql has run.
    optional(everyRow<ExercisePref>(() => mine('exercise_prefs') as never)),
    optional(
      everyRow<{
        session_id: string;
        rpe: number | null;
        feel: Session['feel'];
        avg_hr?: number | null;
      }>(() => mine('session_ratings') as never, 'session_id'),
    ),
  ]);

  const local = useData.getState();
  // Signed out, or someone else signed in, while this ran: nothing of it belongs here any more.
  if (local.userId !== userId) return;
  // An account with a profile always has one. None means the sign-in did not hold (the rules then
  // answer with nothing instead of an error), and nothing must not replace what is here.
  if (!profileRows.length && local.profile) throw new Error('The server did not know the account');

  // Waiting when this began or waiting now: the server may have answered before it got there.
  const waiting = [...queuedBefore, ...queuedNow()];
  const queued = new Set(waiting.map((i) => i.key));
  const deleted = new Set(waiting.filter((i) => i.op === 'delete').map((i) => i.key));
  /** Server rows, except where this device knows better: waiting, or changed while this ran. */
  const merge = <T extends { id: string }>(
    table: string,
    rows: T[],
    then: Record<string, T>,
    now: Record<string, T>,
    waits: (row: T) => boolean = (row) => queued.has(`${table}:${row.id}`),
  ): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const r of rows) {
      const goneHere = deleted.has(`${table}:${r.id}`) || (then[r.id] && !now[r.id]);
      if (!goneHere) out[r.id] = r;
    }
    for (const [id, row] of Object.entries(now)) if (row !== then[id] || waits(row)) out[id] = row;
    return out;
  };

  // Assemble nested programs.
  const exByDay = new Map<string, ProgramExercise[]>();
  for (const e of pexs) {
    const { program_day_id, ...rest } = e as ProgramExercise & {
      program_day_id: string;
      program_days?: unknown;
    };
    delete (rest as { program_days?: unknown }).program_days;
    const list = exByDay.get(program_day_id) ?? [];
    list.push(rest);
    exByDay.set(program_day_id, list);
  }
  const daysByProgram = new Map<string, ProgramDay[]>();
  for (const d of days) {
    const { program_id, ...rest } = d as ProgramDay & { program_id: string; programs?: unknown };
    delete (rest as { programs?: unknown }).programs;
    const list = daysByProgram.get(program_id) ?? [];
    list.push({
      ...rest,
      exercises: (exByDay.get(d.id) ?? []).sort((a, b) => a.position - b.position),
    });
    daysByProgram.set(program_id, list);
  }
  const serverPrograms: Program[] = programs.map((p) => ({
    ...p,
    training_days: p.training_days ?? [],
    phases: p.phases ?? [],
    kind: p.kind ?? 'program',
    days: (daysByProgram.get(p.id) ?? []).sort((a, b) => a.position - b.position),
  }));

  // Assemble sessions with their sets.
  const setsBySession = new Map<string, SetEntry[]>();
  for (const s of sets) {
    if (deleted.has(`set_entries:${s.id}`)) continue;
    const { workout_sessions: _ws, ...row } = s as SetEntry & { workout_sessions?: unknown };
    const list = setsBySession.get(row.session_id) ?? [];
    list.push({ ...row, weight_kg: Number(row.weight_kg), failure: !!row.failure });
    setsBySession.set(row.session_id, list);
  }
  const ratingOf = new Map(ratings.map((r) => [r.session_id, r]));
  const serverSessions: Session[] = sessions.map((s) => ({
    ...s,
    rpe: ratingOf.get(s.id)?.rpe ?? null,
    feel: ratingOf.get(s.id)?.feel ?? null,
    avg_hr: ratingOf.get(s.id)?.avg_hr ?? null,
    volume_kg: Number(s.volume_kg ?? 0),
    notes: s.notes ?? {},
    // Workouts whose sets were not read again have the same ones here (see hasItsSets).
    sets: hasItsSets(before.sessions[s.id], s)
      ? before.sessions[s.id].sets
      : (setsBySession.get(s.id) ?? []).sort(byOrder),
  }));

  const next: Snapshot = {
    userId,
    profile:
      queued.has(`profiles:${userId}`) || local.profile !== before.profile
        ? local.profile
        : (profileRows[0] ?? null),
    priv:
      queued.has(`profile_private:${userId}`) || local.priv !== before.priv
        ? local.priv
        : (privRows[0] ?? null),
    exercises: merge('exercises', exercises, before.exercises, local.exercises),
    programs: merge(
      'programs',
      serverPrograms,
      before.programs,
      local.programs,
      (p) =>
        queued.has(`programs:${p.id}`) ||
        p.days.some(
          (d) =>
            queued.has(`program_days:${d.id}`) ||
            d.exercises.some((e) => queued.has(`program_exercises:${e.id}`)),
        ),
    ),
    sessions: merge(
      'workout_sessions',
      serverSessions,
      before.sessions,
      local.sessions,
      (s) =>
        queued.has(`workout_sessions:${s.id}`) ||
        queued.has(`session_ratings:${s.id}`) ||
        s.sets.some((x) => queued.has(`set_entries:${x.id}`)),
    ),
    bodyweights: merge(
      'bodyweight_logs',
      bodyweights.map((b) => ({ ...b, weight_kg: Number(b.weight_kg) })),
      before.bodyweights,
      local.bodyweights,
    ),
    measurements: merge(
      'body_measurements',
      measurements.map(numericMeasurement),
      before.measurements,
      local.measurements,
    ),
    exercisePrefs: byExercise(
      merge(
        'exercise_prefs',
        exercisePrefs.map((p) => ({
          ...p,
          machine_kg: p.machine_kg == null ? null : Number(p.machine_kg),
        })),
        byId(before.exercisePrefs),
        byId(local.exercisePrefs),
      ),
    ),
  };
  useData.getState().load(next);
}

/** Exercise settings are kept by exercise, but merged by their own id like everything else. */
const byId = (prefs: Record<string, ExercisePref> | undefined) =>
  Object.fromEntries(Object.values(prefs ?? {}).map((p) => [p.id, p]));
const byExercise = (prefs: Record<string, ExercisePref>) =>
  Object.fromEntries(Object.values(prefs).map((p) => [p.exercise_id, p]));

function numericMeasurement(m: BodyMeasurement): BodyMeasurement {
  const out = { ...m } as Record<string, unknown>;
  for (const [k, v] of Object.entries(m)) if (k.endsWith('_cm') && v != null) out[k] = Number(v);
  return out as BodyMeasurement;
}
