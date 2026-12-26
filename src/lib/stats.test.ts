import {
  exerciseHistory,
  goalDates,
  historyBests,
  lastTimeSets,
  liftsSummary,
  weekStats,
} from './stats';
import type { Session, SetEntry } from './types';

let n = 0;
const set = (
  session_id: string,
  exercise_id: string,
  weight_kg: number,
  reps: number,
  set_number = 1,
): SetEntry => ({
  id: `s${n++}`,
  session_id,
  exercise_id,
  exercise_position: 0,
  set_number,
  weight_kg,
  reps,
  done: true,
  is_pr: false,
  updated_at: '',
});

const session = (
  id: string,
  date: Date,
  sets: SetEntry[],
  finishedAt = true,
  pr_count = 0,
): Session => ({
  id,
  user_id: 'u',
  program_day_id: null,
  name: id,
  started_at: date.toISOString(),
  finished_at: finishedAt ? date.toISOString() : null,
  volume_kg: 0,
  set_count: sets.length,
  pr_count,
  updated_at: '',
  sets,
});

const now = new Date(2025, 8, 30, 12); // Tue
const a = session('a', new Date(2025, 8, 22, 18), [
  set('a', 'bench', 90, 8, 1),
  set('a', 'bench', 90, 7, 2),
]);
const b = session('b', new Date(2025, 8, 29, 18), [set('b', 'bench', 95, 8, 1)], true, 1);
const live = session('c', new Date(2025, 8, 30, 10), [set('c', 'bench', 200, 1)], false);
const all = [a, b, live];

describe('stats', () => {
  it('ignores unfinished sessions in bests', () => {
    expect(historyBests(all).bench.weight).toBe(95);
  });

  it('finds last time sets from the latest finished session', () => {
    expect(lastTimeSets(all, 'bench').map((s) => s.weight_kg)).toEqual([95]);
    expect(lastTimeSets(all, 'bench', 'b').map((s) => s.reps)).toEqual([8, 7]);
  });

  it('computes this week', () => {
    // b has one set: its volume and PR show, but it does not count toward the goal.
    const w = weekStats(all, now);
    expect(w.workouts).toBe(0);
    expect(w.volumeKg).toBe(760);
    expect(w.prs).toBe(1);
  });

  it('counts a workout toward the goal from 3 working sets, warm-ups left out', () => {
    const three = session('d', new Date(2025, 8, 29, 9), [
      set('d', 'bench', 60, 10, 1),
      set('d', 'bench', 60, 10, 2),
      set('d', 'bench', 60, 10, 3),
    ]);
    const warm = { ...three.sets[0], warmup: true };
    const withWarmup = { ...three, id: 'e', sets: [warm, three.sets[1], three.sets[2]] };
    expect(weekStats([three], now).workouts).toBe(1);
    expect(weekStats([withWarmup], now).workouts).toBe(0);
    expect(goalDates([a, three, withWarmup])).toEqual([new Date(three.started_at)]);
  });

  it('lists exercise history oldest first', () => {
    expect(exerciseHistory(all, 'bench').map((h) => h.sessionId)).toEqual(['a', 'b']);
  });

  it('summarises lifts with a gain', () => {
    const [l] = liftsSummary(all, now);
    expect(l.best.weight).toBe(95);
    expect(l.spark).toHaveLength(2);
    expect(l.gain).toBe(6.5); // 95×8 (120.3) − 90×8 (114) = 6.3 → 6.5
  });

  it('goes by reps for an exercise never done with a weight', () => {
    const now = new Date(2025, 8, 30);
    const all = [
      session('a', new Date(2025, 8, 1), [set('a', 'pushup', 0, 12), set('a', 'pushup', 0, 15, 2)]),
      session('b', new Date(2025, 8, 20), [set('b', 'pushup', 0, 20)]),
    ];
    const [l] = liftsSummary(all, now);
    expect(l.reps).toBe(true);
    expect(l.best.reps).toBe(20);
    expect(l.spark).toEqual([15, 20]);
    expect(l.gain).toBe(5);
  });

  it('goes by 1RM as soon as one session had a weight', () => {
    const now = new Date(2025, 8, 30);
    const all = [
      session('a', new Date(2025, 8, 1), [set('a', 'dips', 0, 12)]),
      session('b', new Date(2025, 8, 20), [set('b', 'dips', 10, 8)]),
    ];
    const [l] = liftsSummary(all, now);
    expect(l.reps).toBe(false);
    expect(l.best.weight).toBe(10);
  });
});
