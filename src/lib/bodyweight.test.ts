import catalog from '@/data/exercises.json';

import { BODYWEIGHT_LIFTS, bodyweightOn, isBodyweightLift, withBodyweight } from './bodyweight';
import { reflagPRs } from './sessionEdit';
import type { Session, SetEntry } from './types';

const set = (p: Partial<SetEntry> & { id: string }): SetEntry => ({
  session_id: 's',
  exercise_id: 'pullup',
  exercise_position: 0,
  set_number: 1,
  weight_kg: 0,
  reps: 8,
  done: true,
  is_pr: false,
  updated_at: '',
  ...p,
});

const session = (sets: SetEntry[], started = '2026-12-10T18:00:00Z'): Session => ({
  id: 's',
  user_id: 'u',
  program_day_id: null,
  name: 'Pull',
  started_at: started,
  finished_at: null,
  volume_kg: 0,
  set_count: 0,
  pr_count: 0,
  updated_at: '',
  sets,
});

describe('bodyweight lifts', () => {
  it('names only catalog exercises', () => {
    const names = new Set((catalog as { name: string }[]).map((e) => e.name));
    expect([...BODYWEIGHT_LIFTS].filter((n) => !names.has(n))).toEqual([]);
  });

  it('counts pull-ups and dips, not assisted or bench versions', () => {
    expect(isBodyweightLift('Pull Up')).toBe(true);
    expect(isBodyweightLift('Dips')).toBe(true);
    expect(isBodyweightLift('Assisted Pull Up')).toBe(false);
    expect(isBodyweightLift('Bench Dip Knees Bent')).toBe(false);
    expect(isBodyweightLift('Push Up')).toBe(false);
    expect(isBodyweightLift(undefined)).toBe(false);
  });
});

describe('bodyweightOn', () => {
  const logs = [
    { logged_on: '2026-11-01', weight_kg: 80 },
    { logged_on: '2026-12-01', weight_kg: 78 },
  ];
  it('takes the latest log on or before the day', () => {
    expect(bodyweightOn(logs, '2026-12-10')).toBe(78);
    expect(bodyweightOn(logs, '2026-12-01')).toBe(78);
    expect(bodyweightOn(logs, '2026-11-15')).toBe(80);
  });
  it('falls back to the first log after, and to null', () => {
    expect(bodyweightOn(logs, '2026-10-01')).toBe(80);
    expect(bodyweightOn([], '2026-10-01')).toBeNull();
  });
});

describe('withBodyweight', () => {
  const isBw = (id: string) => id === 'pullup';
  it('adds the bodyweight to bodyweight lifts only', () => {
    const s = session([
      set({ id: 'a', weight_kg: 10 }),
      set({ id: 'b', exercise_id: 'row', weight_kg: 60 }),
    ]);
    const out = withBodyweight(s, isBw, () => 78);
    expect(out.sets.map((x) => x.weight_kg)).toEqual([88, 60]);
    expect(s.sets[0].weight_kg).toBe(10);
  });
  it('leaves the session alone without a bodyweight or a bodyweight lift', () => {
    const s = session([set({ id: 'a' })]);
    expect(withBodyweight(s, isBw, () => null)).toBe(s);
    const rows = session([set({ id: 'b', exercise_id: 'row' })]);
    expect(withBodyweight(rows, isBw, () => 78)).toBe(rows);
  });
});

describe('PRs with bodyweight', () => {
  const isBw = (id: string) => id === 'pullup';
  const logs = [
    { logged_on: '2026-11-01', weight_kg: 80 },
    { logged_on: '2026-12-01', weight_kg: 86 },
  ];
  const load = (s: Session) => withBodyweight(s, isBw, (day) => bodyweightOn(logs, day));
  const done = (id: string, started: string, kg: number): Session => ({
    ...session([set({ id: `${id}-1`, session_id: id, weight_kg: kg, reps: 5 })], started),
    id,
    finished_at: started,
  });

  it('a lighter belt at a heavier bodyweight is a PR, and the sets keep the extra weight', () => {
    const before = done('a', '2026-11-10T18:00:00Z', 10); // 80 + 10 = 90 kg
    const now = done('b', '2026-12-10T18:00:00Z', 5); // 86 + 5 = 91 kg
    const [plain] = reflagPRs([before, now], 'b', new Set(['pullup']));
    expect(plain.sets[0].is_pr).toBe(false);
    const [loaded] = reflagPRs([before, now], 'b', new Set(['pullup']), load);
    expect(loaded.sets[0].is_pr).toBe(true);
    expect(loaded.sets[0].weight_kg).toBe(5);
    expect(loaded.volume_kg).toBe(25);
  });
});
