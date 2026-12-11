/** Numbers for the post-workout summary. Pure — covered by summary.test.ts. */
import { liftWeight } from './bodyweight';
import { isMain } from './dropsets';
import {
  e1rm,
  isSideSet,
  prKinds,
  repsText,
  volume,
  weekStreak,
  workReps,
  type Best,
  type PrKinds,
} from './formulas';
import { countsForGoal, finished, goalDates, historyBests } from './stats';
import { supersetLetters } from './supersets';
import type { Session, SetEntry } from './types';
import { comparableWorkout, type WorkoutKind } from './workoutType';

export interface ExerciseLine {
  exerciseId: string;
  sets: SetEntry[];
  volumeKg: number;
  top: { weight: number; reps: number; e1rm: number };
  /** "A", "B"… when the exercise was done in a superset. */
  superset: string | null;
  drops: number;
  failures: number;
}

export interface PrLine {
  exerciseId: string;
  kinds: PrKinds;
  /** The set that beat the old record by the most. */
  weight: number;
  reps: number;
  e1rm: number;
  before: Best;
}

export interface WorkoutSummary {
  durationMs: number;
  volumeKg: number;
  sets: number;
  reps: number;
  exercises: ExerciseLine[];
  prs: PrLine[];
  /** Sets taken to failure and drop sets. */
  failures: number;
  drops: number;
  /** What kind of workout this was, read from the muscles (Push, Legs, Upper…). */
  kind: WorkoutKind | null;
  /**
   * The last comparable workout: the same program day (or name), otherwise the same kind of
   * workout with similar muscles, so a leg day is never compared with an arm day.
   */
  previous: {
    volumeKg: number;
    durationMs: number;
    date: string;
    name: string;
    match: 'same' | 'similar';
  } | null;
  /** `counts`: whether this workout counts toward the goal (stats.countsForGoal). */
  week: { done: number; target: number; streak: number; counts: boolean };
}

const duration = (s: Session) =>
  s.finished_at ? new Date(s.finished_at).getTime() - new Date(s.started_at).getTime() : 0;

export function buildSummary(
  session: Session,
  all: Session[],
  weeklyTarget: number,
  musclesOf: (exerciseId: string) => string[] = () => [],
  /** The weights for bests and PRs (my bodyweight on pull-ups and dips); volume keeps the sets'. */
  load: (s: Session) => Session = (s) => s,
): WorkoutSummary {
  const lifted = new Map(load(session).sets.map((s) => [s.id, s.weight_kg]));
  const weightOf = (s: SetEntry) => lifted.get(s.id) ?? s.weight_kg;
  // Warm-ups are logged but left out of every number here.
  const done = session.sets
    .filter((x) => x.done && !x.warmup)
    .sort((a, b) => a.exercise_position - b.exercise_position || a.set_number - b.set_number);

  const byPos = new Map<number, SetEntry[]>();
  for (const s of done)
    byPos.set(s.exercise_position, [...(byPos.get(s.exercise_position) ?? []), s]);
  const exercises: ExerciseLine[] = [...byPos.values()].map((sets) => {
    const top = sets.reduce(
      (b, s) => {
        const est = e1rm(weightOf(s), s.reps);
        return est > b.e1rm ? { weight: weightOf(s), reps: s.reps, e1rm: est } : b;
      },
      { weight: 0, reps: 0, e1rm: 0 },
    );
    return {
      exerciseId: sets[0].exercise_id,
      sets,
      volumeKg: volume(sets),
      top,
      superset: null,
      drops: sets.filter((s) => !isMain(s)).length,
      failures: sets.filter((s) => s.failure).length,
    };
  });
  const letters = supersetLetters(exercises.map((e) => ({ superset: e.sets[0].superset_id })));
  exercises.forEach((e, i) => (e.superset = letters[i]));

  // PRs: per exercise, the best set against everything before this workout.
  const history = historyBests(all.map(load), session.id);
  const prs: PrLine[] = [];
  for (const line of exercises) {
    const before = history[line.exerciseId];
    if (!before) continue;
    let best: PrLine | null = null;
    for (const s of line.sets) {
      const kinds = prKinds(weightOf(s), s.reps, before);
      if (!kinds.weight && !kinds.e1rm) continue;
      const est = e1rm(weightOf(s), s.reps);
      if (!best || est > best.e1rm)
        best = {
          exerciseId: line.exerciseId,
          kinds,
          weight: weightOf(s),
          reps: s.reps,
          e1rm: est,
          before,
        };
    }
    if (best) {
      // Report every kind beaten by any set of this exercise.
      for (const s of line.sets) {
        const k = prKinds(weightOf(s), s.reps, before);
        best.kinds = { weight: best.kinds.weight || k.weight, e1rm: best.kinds.e1rm || k.e1rm };
        if (k.weight && weightOf(s) > best.weight) {
          best.weight = weightOf(s);
          best.reps = s.reps;
        }
      }
      prs.push(best);
    }
  }

  const earlier = finished(all).filter(
    (s) => s.id !== session.id && s.started_at < session.started_at,
  );
  const comparable = comparableWorkout({ ...session, sets: done }, earlier, musclesOf);
  const prev = comparable?.session;

  // Only workouts that count toward the goal. This one counts as finished even before it is saved.
  const counts = countsForGoal({
    ...session,
    finished_at: session.finished_at ?? session.started_at,
  });
  const dates = goalDates(finished(all).filter((s) => s.id !== session.id));
  if (counts) dates.push(new Date(session.started_at));
  const now = new Date(session.started_at);
  const weekStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - ((now.getDay() + 6) % 7),
  );

  return {
    durationMs: duration(session),
    volumeKg: volume(done),
    sets: done.length,
    reps: done.reduce((n, s) => n + workReps(s), 0),
    exercises,
    prs,
    failures: done.filter((s) => s.failure).length,
    drops: done.filter((s) => !isMain(s)).length,
    kind: comparable?.kind ?? null,
    previous: prev
      ? {
          volumeKg: prev.volume_kg || volume(prev.sets),
          durationMs: duration(prev),
          date: prev.started_at,
          name: prev.name,
          match: comparable.match,
        }
      : null,
    week: {
      done: dates.filter((d) => d >= weekStart).length,
      target: weeklyTarget,
      streak: weekStreak(dates, weeklyTarget, now),
      counts,
    },
  };
}

/**
 * "100 × 8, 100 × 7, 97.5 × 8" (same weight collapsed: "100 kg × 8, 7, 6"), then
 * "· 2 drop sets" when there were any.
 */
export function setsLine(all: SetEntry[], bodyweight = false): string {
  const sets = all.filter(isMain);
  const drops = all.length - sets.length;
  const tail = drops ? ` · ${drops} drop set${drops === 1 ? '' : 's'}` : '';
  if (sets.length && sets.every((s) => s.weight_kg === sets[0].weight_kg))
    return `${liftWeight(sets[0].weight_kg, bodyweight, true)} × ${sets.map(repsText).join(', ')}${tail}`;
  return (
    sets.map((s) => `${liftWeight(s.weight_kg, bodyweight)} × ${repsText(s)}`).join(', ') + tail
  );
}

/**
 * Reps per side over the per-side sets of an exercise, when one side did fewer:
 * "Right side 3 reps behind (27 vs 30)". Null when even or not logged per side.
 */
export function weakerSide(sets: SetEntry[]): string | null {
  const side = sets.filter(isSideSet);
  if (!side.length) return null;
  const left = side.reduce((n, s) => n + s.left_reps!, 0);
  const right = side.reduce((n, s) => n + s.right_reps!, 0);
  if (left === right) return null;
  const [weak, a, b] = left < right ? ['Left', left, right] : ['Right', right, left];
  return `${weak} side ${b - a} rep${b - a === 1 ? '' : 's'} behind (${a} vs ${b})`;
}

/** "+12 %" / "−3 %" / "same" */
export function percentChange(now: number, before: number): string {
  if (!before) return '';
  const p = Math.round(((now - before) / before) * 100);
  if (p === 0) return 'same';
  return `${p > 0 ? '+' : '−'}${Math.abs(p)} %`;
}
