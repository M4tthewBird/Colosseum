import { cardioSnapshotOf, copyExercises, postSummary, snapshotOf } from './forum';
import type { Session, SetEntry } from './types';

const set = (p: Partial<SetEntry> & { id: string }): SetEntry => ({
  session_id: 's',
  exercise_id: 'bench',
  exercise_position: 0,
  set_number: 1,
  weight_kg: 100,
  reps: 8,
  done: true,
  is_pr: false,
  updated_at: '',
  ...p,
});

const session: Session = {
  id: 's',
  user_id: 'u',
  program_day_id: null,
  name: 'Push',
  started_at: '2026-10-10T18:00:00Z',
  finished_at: '2026-10-10T19:05:00Z',
  volume_kg: 0,
  set_count: 0,
  pr_count: 0,
  updated_at: '',
  sets: [
    set({ id: 'a', set_number: 1, reps: 8 }),
    set({ id: 'b', set_number: 2, reps: 6, failure: true }),
    set({ id: 'b1', set_number: 2, weight_kg: 80, reps: 5, drop_of: 'b' }),
    set({ id: 'c', set_number: 3, done: false }),
    set({
      id: 'd',
      exercise_id: 'fly',
      exercise_position: 1,
      weight_kg: 20,
      reps: 12,
      superset_id: 'x',
    }),
    set({
      id: 'e',
      exercise_id: 'raise',
      exercise_position: 2,
      weight_kg: 10,
      reps: 15,
      superset_id: 'x',
    }),
  ],
};
const names = {
  bench: { name: 'Bench Press', muscles: ['chest'] },
  fly: { name: 'Pec Deck', muscles: ['chest'] },
};

describe('forum snapshot', () => {
  const w = snapshotOf(session, names, 'Push');

  it('keeps done sets per exercise with drops and failure', () => {
    expect(w.duration_min).toBe(65);
    expect(w.volume_kg).toBe(100 * 8 + 100 * 6 + 80 * 5 + 20 * 12 + 10 * 15);
    expect(w.exercises.map((e) => e.name)).toEqual(['Bench Press', 'Pec Deck', 'Exercise']);
    expect(w.exercises[0].sets).toEqual([
      { kg: 100, reps: 8 },
      { kg: 100, reps: 6, failure: true, drops: [{ kg: 80, reps: 5 }] },
    ]);
    expect(postSummary(w)).toBe('3 exercises · 4 sets');
  });

  it('copies into program exercises with new superset ids', () => {
    let n = 0;
    const ex = copyExercises(
      w,
      (e) => `my-${e.exercise_id}`,
      () => `id${n++}`,
    );
    expect(ex.map((e) => [e.exercise_id, e.sets, e.reps_min, e.reps_max])).toEqual([
      ['my-bench', 2, 6, 8],
      ['my-fly', 1, 12, 12],
      ['my-raise', 1, 15, 15],
    ]);
    expect(ex[0].superset_id).toBeNull();
    expect(ex[1].superset_id).toBe(ex[2].superset_id);
    expect(ex[1].superset_id).not.toBe('x');
  });
});

describe('forum cardio snapshot', () => {
  const cardio = (p: Partial<Session>): Session => ({
    ...session,
    sets: [],
    name: 'Run',
    kind: 'run',
    distance_m: 5200,
    duration_s: 1600,
    run_place: 'outdoor',
    elevation_m: 40,
    avg_hr: 150,
    notes: { run: 'private note' },
    ...p,
  });

  it('keeps distance, time and place but not heart rate or notes', () => {
    const w = cardioSnapshotOf(cardio({}))!;
    expect(w.kind).toBe('Run');
    expect(w.exercises).toEqual([]);
    expect(w.duration_min).toBe(27);
    expect(w.cardio).toEqual({
      sport: 'run',
      distance_m: 5200,
      duration_s: 1600,
      place: 'outdoor',
      elevation_m: 40,
    });
    expect(JSON.stringify(w)).not.toContain('150');
    expect(JSON.stringify(w)).not.toContain('private');
  });

  it('summarises each sport', () => {
    expect(postSummary(cardioSnapshotOf(cardio({}))!)).toBe('5.2 km · 26:40 · 5:08 /km');
    expect(
      postSummary(cardioSnapshotOf(cardio({ kind: 'ride', distance_m: 40000, duration_s: 4800 }))!),
    ).toBe('40 km · 1:20:00 · 30.0 km/h');
    expect(
      postSummary(cardioSnapshotOf(cardio({ kind: 'swim', distance_m: 1500, duration_s: 1680 }))!),
    ).toBe('1500 m · 28:00 · 1:52 /100 m');
  });

  it('skips a lifting session or one without distance', () => {
    expect(cardioSnapshotOf(session)).toBeNull();
    expect(cardioSnapshotOf(cardio({ distance_m: null }))).toBeNull();
  });
});
