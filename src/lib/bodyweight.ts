/**
 * Pull-ups, chin-ups, muscle-ups and dips lift the whole body. A set stores only the extra weight
 * (a belt or a vest; 0 = none), and the user's own bodyweight is added on their device for their
 * own e1RM, PRs and progress. The weight never goes into a set, so it never reaches the server,
 * friends or the Arena (CLAUDE.md: bodyweight is private). Volume stays the extra weight only,
 * because a workout's volume is shared. Pure — see bodyweight.test.ts.
 */
import { toLocalDate } from './dates';
import { formatKg } from './formulas';
import type { Session } from './types';

type Log = { logged_on: string; weight_kg: number };

/**
 * Chosen by hand from the catalog: exercises where you hang or support your whole body. Assisted,
 * machine, band, bench and floor versions are left out (they do not lift the whole body). Every
 * name is checked against the catalog in bodyweight.test.ts.
 */
export const BODYWEIGHT_LIFTS = new Set([
  // Pull-ups and chin-ups
  'Pull Up',
  'Chin Up',
  'Neutral Grip Pull Up',
  'Pull Up Neutral Grip',
  'Wide Grip Pull Up',
  'Close Grip Chin Up',
  'Chin Ups Narrow Parallel Grip',
  'Mixed Grip Chin Up',
  'Reverse Grip Pull Up',
  'Shoulder Grip Pull Up',
  'Biceps Pull Up',
  'Biceps Narrow Pull Ups',
  'Rear Pull Up',
  'Wide Grip Rear Pull Up',
  'L Pull Up',
  'Archer Pull Up',
  'One Arm Chin Up',
  'Weighted Pull Up',
  'Weighted One Hand Pull Up',
  'Weighted Close Grip Chin Up on Dip Cage',
  // Muscle-ups
  'Muscle Up',
  'Kipping Muscle Up',
  'Muscle Up on Vertical Bar',
  'Weighted Muscle Up',
  'Weighted Muscle Up on Bar',
  // Dips on bars or rings
  'Dips',
  'Ring Dips',
  'Korean Dips',
  'Chest Dip on Dip Pull Up Cage',
  'Chest Dip on Straight Bar',
  'Wide Grip Chest Dip on High Parallel Bars',
  'Weighted Straight Bar Dip',
  'Weighted Tricep Dips',
  'Weighted Triceps Dip on High Parallel Bars',
]);

export function isBodyweightLift(name: string | null | undefined): boolean {
  return !!name && BODYWEIGHT_LIFTS.has(name);
}

/**
 * A set's weight as text. For a bodyweight lift it is the extra weight, so "+10" or "BW" (none),
 * never the bodyweight itself: "+10 kg" and "BW" with `unit`.
 */
export function liftWeight(kg: number, bodyweight: boolean, unit = false): string {
  if (bodyweight && !(kg > 0)) return 'BW';
  const n = (bodyweight ? '+' : '') + formatKg(kg);
  return unit ? `${n} kg` : n;
}

/**
 * The bodyweight on a day: the latest log on or before it, else the first log after it (a workout
 * from before the first weigh-in). Null with no logs.
 */
export function bodyweightOn(logs: Log[], day: string): number | null {
  let before: Log | null = null;
  let after: Log | null = null;
  for (const l of logs) {
    if (!(l.weight_kg > 0)) continue;
    if (l.logged_on <= day) {
      if (!before || l.logged_on > before.logged_on) before = l;
    } else if (!after || l.logged_on < after.logged_on) after = l;
  }
  return (before ?? after)?.weight_kg ?? null;
}

/**
 * The session with the bodyweight added to every set of a bodyweight lift, for the owner's own
 * strength numbers (e1RM, PRs, progress). Never save or send what this returns.
 */
export function withBodyweight(
  session: Session,
  isBodyweight: (exerciseId: string) => boolean,
  bodyweightAt: (day: string) => number | null,
): Session {
  if (!session.sets.some((x) => isBodyweight(x.exercise_id))) return session;
  const bw = bodyweightAt(toLocalDate(new Date(session.started_at)));
  if (!bw) return session;
  return {
    ...session,
    sets: session.sets.map((x) =>
      isBodyweight(x.exercise_id) ? { ...x, weight_kg: x.weight_kg + bw } : x,
    ),
  };
}
