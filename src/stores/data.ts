/**
 * The signed-in user's own data, persisted on the device. Screens read from here, so everything
 * works offline. Every write also goes to the sync queue.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { toLocalDate } from '@/lib/dates';
import { scheduleFlush, setParentLookup } from '@/lib/sync';
import { lazyStorage } from '@/lib/storage';
import type {
  BodyMeasurement,
  BodyweightLog,
  Exercise,
  ExercisePref,
  MeasurementKey,
  Profile,
  ProfilePrivate,
  Program,
  ProgramDay,
  Session,
  SetEntry,
} from '@/lib/types';
import { nowIso, stableUuid } from '@/lib/uuid';
import { useQueue, type QueueItem } from './queue';

type Enq = Omit<QueueItem, 'key'>;

export interface Snapshot {
  userId: string;
  profile: Profile | null;
  priv: ProfilePrivate | null;
  exercises: Record<string, Exercise>;
  programs: Record<string, Program>;
  sessions: Record<string, Session>;
  bodyweights: Record<string, BodyweightLog>;
  measurements: Record<string, BodyMeasurement>;
  /** Keyed by exercise id. */
  exercisePrefs: Record<string, ExercisePref>;
}

interface DataState extends Snapshot {
  hydrated: boolean;
  reset: () => void;
  load: (s: Snapshot) => void;
  saveProfile: (p: Profile) => void;
  savePrivate: (p: ProfilePrivate) => void;
  saveExercise: (e: Exercise) => void;
  saveProgram: (p: Program) => void;
  deleteProgram: (id: string) => void;
  setActiveProgram: (id: string) => void;
  putSession: (s: Session) => void;
  deleteSession: (id: string) => void;
  logBodyweight: (kg: number, date?: Date) => void;
  logMeasurements: (values: Partial<Record<MeasurementKey, number>>, date?: Date) => void;
  setMachineWeight: (exerciseId: string, kg: number | null) => void;
  /** Log left and right reps separately for this exercise. */
  setEachSide: (exerciseId: string, on: boolean) => void;
  toggleFavorite: (exerciseId: string) => void;
  saveExercisePref: (
    exerciseId: string,
    patch: Partial<Pick<ExercisePref, 'machine_kg' | 'each_side' | 'favorite'>>,
  ) => void;
}

const empty: Snapshot = {
  userId: '',
  profile: null,
  priv: null,
  exercises: {},
  programs: {},
  sessions: {},
  bodyweights: {},
  measurements: {},
  exercisePrefs: {},
};

function enqueue(items: Enq[]) {
  if (items.length === 0) return;
  useQueue.getState().enqueue(items);
  scheduleFlush();
}

function programRow(p: Program): Record<string, unknown> {
  const { days: _days, ...row } = p;
  return row;
}

function dayRow(d: ProgramDay, programId: string): Record<string, unknown> {
  const { exercises: _exercises, ...row } = d;
  return { ...row, program_id: programId };
}

export function programRows(p: Program): Enq[] {
  const out: Enq[] = [{ table: 'programs', op: 'upsert', id: p.id, row: programRow(p) }];
  for (const d of p.days) {
    out.push({ table: 'program_days', op: 'upsert', id: d.id, row: dayRow(d, p.id) });
    for (const e of d.exercises) {
      out.push({
        table: 'program_exercises',
        op: 'upsert',
        id: e.id,
        row: { ...e, program_day_id: d.id },
      });
    }
  }
  return out;
}

/** Queue keys of the exercises of a day that goes: the server drops them with the day. */
const exerciseKeys = (d: ProgramDay) => d.exercises.map((e) => `program_exercises:${e.id}`);

/**
 * The shared session row. How it felt and a run's heart rate go to the private session_ratings
 * table instead.
 */
function sessionRow(s: Session): Record<string, unknown> {
  const { sets: _sets, rpe: _rpe, feel: _feel, avg_hr: _hr, ...row } = s;
  return row;
}

function setChanged(a: SetEntry | undefined, b: SetEntry): boolean {
  return (
    !a ||
    a.weight_kg !== b.weight_kg ||
    a.reps !== b.reps ||
    (a.left_reps ?? null) !== (b.left_reps ?? null) ||
    (a.right_reps ?? null) !== (b.right_reps ?? null) ||
    a.done !== b.done ||
    a.is_pr !== b.is_pr ||
    a.set_number !== b.set_number ||
    a.exercise_position !== b.exercise_position ||
    a.exercise_id !== b.exercise_id ||
    (a.superset_id ?? null) !== (b.superset_id ?? null) ||
    (a.drop_of ?? null) !== (b.drop_of ?? null) ||
    !!a.failure !== !!b.failure ||
    !!a.warmup !== !!b.warmup
  );
}

export const useData = create<DataState>()(
  persist(
    (set, get) => ({
      ...empty,
      hydrated: false,

      reset: () => set({ ...empty }),
      load: (s) => set({ ...s, exercisePrefs: s.exercisePrefs ?? {} }),

      saveProfile: (p) => {
        set({ profile: p });
        enqueue([{ table: 'profiles', op: 'upsert', id: p.id, row: { ...p } }]);
      },

      savePrivate: (p) => {
        set({ priv: p });
        enqueue([{ table: 'profile_private', op: 'upsert', id: p.user_id, row: { ...p } }]);
      },

      saveExercise: (e) => {
        set((s) => ({ exercises: { ...s.exercises, [e.id]: e } }));
        enqueue([{ table: 'exercises', op: 'upsert', id: e.id, row: { ...e } }]);
      },

      saveProgram: (p) => {
        const prev = get().programs[p.id];
        const next = { ...p, updated_at: nowIso() };
        const ops: Enq[] = [];
        if (prev) {
          const keepDays = new Set(next.days.map((d) => d.id));
          const keepEx = new Set(next.days.flatMap((d) => d.exercises.map((e) => e.id)));
          for (const d of prev.days) {
            if (!keepDays.has(d.id)) {
              // Its exercises may still be waiting behind it; without the day they would be refused.
              useQueue.getState().drop(exerciseKeys(d));
              ops.push({ table: 'program_days', op: 'delete', id: d.id });
            } else
              for (const e of d.exercises)
                if (!keepEx.has(e.id))
                  ops.push({ table: 'program_exercises', op: 'delete', id: e.id });
          }
        }
        set((s) => ({ programs: { ...s.programs, [p.id]: next } }));
        enqueue([...programRows(next), ...ops]);
      },

      deleteProgram: (id) => {
        const days = get().programs[id]?.days ?? [];
        set((s) => {
          const programs = { ...s.programs };
          delete programs[id];
          return { programs };
        });
        // Made offline and deleted offline: its days and exercises must not go up after it.
        useQueue.getState().drop(days.flatMap((d) => [`program_days:${d.id}`, ...exerciseKeys(d)]));
        enqueue([{ table: 'programs', op: 'delete', id }]);
      },

      setActiveProgram: (id) => {
        const programs = { ...get().programs };
        const ops: Enq[] = [];
        const now = nowIso();
        // Deactivate first so the "one active program" index never conflicts.
        for (const p of Object.values(programs)) {
          if (p.is_active && p.id !== id) {
            programs[p.id] = { ...p, is_active: false, updated_at: now };
            ops.push({
              table: 'programs',
              op: 'upsert',
              id: p.id,
              row: programRow(programs[p.id]),
            });
          }
        }
        const target = programs[id];
        if (target) {
          programs[id] = {
            ...target,
            is_active: true,
            started_on: toLocalDate(new Date()),
            updated_at: now,
          };
          ops.push({ table: 'programs', op: 'upsert', id, row: programRow(programs[id]) });
        }
        set({ programs });
        enqueue(ops);
      },

      putSession: (next) => {
        const prev = get().sessions[next.id];
        const now = nowIso();
        const prevSets = new Map((prev?.sets ?? []).map((x) => [x.id, x]));
        const ops: Enq[] = [];
        const sets = next.sets.map((x) => {
          if (!setChanged(prevSets.get(x.id), x)) return x;
          const changed = { ...x, updated_at: now };
          ops.push({ table: 'set_entries', op: 'upsert', id: x.id, row: { ...changed } });
          return changed;
        });
        const nextIds = new Set(sets.map((x) => x.id));
        for (const id of prevSets.keys())
          if (!nextIds.has(id)) ops.push({ table: 'set_entries', op: 'delete', id });
        const s: Session = { ...next, sets, updated_at: now };
        // The session row goes first so its sets never reference a missing session.
        ops.unshift({ table: 'workout_sessions', op: 'upsert', id: s.id, row: sessionRow(s) });
        if (
          (prev?.rpe ?? null) !== (s.rpe ?? null) ||
          (prev?.avg_hr ?? null) !== (s.avg_hr ?? null) ||
          JSON.stringify(prev?.feel ?? null) !== JSON.stringify(s.feel ?? null)
        )
          ops.push({
            table: 'session_ratings',
            op: 'upsert',
            id: s.id,
            row: {
              session_id: s.id,
              user_id: s.user_id,
              rpe: s.rpe ?? null,
              feel: s.feel ?? null,
              ...(s.avg_hr != null || prev?.avg_hr != null ? { avg_hr: s.avg_hr ?? null } : {}),
              updated_at: now,
            },
          });
        set((st) => ({ sessions: { ...st.sessions, [s.id]: s } }));
        enqueue(ops);
      },

      deleteSession: (id) => {
        set((s) => {
          const sessions = { ...s.sessions };
          delete sessions[id];
          return { sessions };
        });
        // Its sets may still be waiting behind the workout. The delete takes the workout's place
        // in the queue, so they would reach the server after it and be refused; the server drops
        // the ones it has with the workout anyway.
        useQueue.getState().dropForSession(id);
        enqueue([{ table: 'workout_sessions', op: 'delete', id }]);
      },

      logBodyweight: (kg, date = new Date()) => {
        const { userId, bodyweights } = get();
        const day = toLocalDate(date);
        const existing = Object.values(bodyweights).find((b) => b.logged_on === day);
        const row: BodyweightLog = {
          // One row per day: two devices logging the same day offline make the same id, so the
          // second one updates the first instead of being refused.
          id: existing?.id ?? stableUuid(`bodyweight:${userId}:${day}`),
          user_id: userId,
          logged_on: day,
          weight_kg: kg,
        };
        set((s) => ({ bodyweights: { ...s.bodyweights, [row.id]: row } }));
        enqueue([{ table: 'bodyweight_logs', op: 'upsert', id: row.id, row: { ...row } }]);
      },

      logMeasurements: (values, date = new Date()) => {
        const { userId, measurements } = get();
        const day = toLocalDate(date);
        const existing = Object.values(measurements).find((m) => m.logged_on === day);
        const row: BodyMeasurement = {
          id: existing?.id ?? stableUuid(`measurement:${userId}:${day}`),
          user_id: userId,
          logged_on: day,
          chest_cm: null,
          shoulders_cm: null,
          biceps_l_cm: null,
          biceps_r_cm: null,
          forearms_cm: null,
          waist_cm: null,
          thighs_cm: null,
          calves_cm: null,
          ...existing,
          ...values,
        };
        set((s) => ({ measurements: { ...s.measurements, [row.id]: row } }));
        enqueue([{ table: 'body_measurements', op: 'upsert', id: row.id, row: { ...row } }]);
      },

      setMachineWeight: (exerciseId, kg) => get().saveExercisePref(exerciseId, { machine_kg: kg }),
      setEachSide: (exerciseId, on) => get().saveExercisePref(exerciseId, { each_side: on }),
      toggleFavorite: (exerciseId) =>
        get().saveExercisePref(exerciseId, {
          favorite: !get().exercisePrefs[exerciseId]?.favorite,
        }),

      saveExercisePref: (exerciseId, patch) => {
        const { userId, exercisePrefs } = get();
        const prev = exercisePrefs[exerciseId];
        const row: ExercisePref = {
          machine_kg: prev?.machine_kg ?? null,
          each_side: prev?.each_side ?? false,
          favorite: prev?.favorite ?? false,
          ...patch,
          // One row per user and exercise: every device computes the same id, so setting it on
          // two devices offline syncs as an update instead of a unique-key conflict.
          id: stableUuid(`exercise-pref:${userId}:${exerciseId}`),
          user_id: userId,
          exercise_id: exerciseId,
          updated_at: nowIso(),
        };
        set((s) => ({ exercisePrefs: { ...s.exercisePrefs, [exerciseId]: row } }));
        enqueue([{ table: 'exercise_prefs', op: 'upsert', id: row.id, row: { ...row } }]);
      },
    }),
    {
      name: 'colosseum-data',
      storage: lazyStorage(),
      partialize: (s): Snapshot => ({
        userId: s.userId,
        profile: s.profile,
        priv: s.priv,
        exercises: s.exercises,
        programs: s.programs,
        sessions: s.sessions,
        bodyweights: s.bodyweights,
        measurements: s.measurements,
        exercisePrefs: s.exercisePrefs,
      }),
      onRehydrateStorage: () => () => {
        useData.setState({ hydrated: true });
      },
    },
  ),
);

// A refused row asks whether what it belongs to is still here (see lib/sync settleOrphan).
setParentLookup((item) => {
  const st = useData.getState();
  if (!st.hydrated) return undefined;
  const row = item.row ?? {};
  switch (item.table) {
    case 'set_entries':
    case 'session_ratings': {
      const s = st.sessions[String(row.session_id)];
      return s ? [{ table: 'workout_sessions', row: sessionRow(s) }] : null;
    }
    case 'program_days': {
      const p = st.programs[String(row.program_id)];
      return p?.days.some((d) => d.id === item.id)
        ? [{ table: 'programs', row: programRow(p) }]
        : null;
    }
    case 'program_exercises': {
      for (const p of Object.values(st.programs)) {
        const d = p.days.find((x) => x.exercises.some((e) => e.id === item.id));
        if (d)
          return [
            { table: 'programs', row: programRow(p) },
            { table: 'program_days', row: dayRow(d, p.id) },
          ];
      }
      return null;
    }
    default:
      return undefined;
  }
});
