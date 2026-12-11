/**
 * The user's own bodyweight added to their pull-ups and dips (lib/bodyweight.ts), from the logs on
 * this device. Only for the owner's own numbers: a friend's sessions are never loaded with it, and
 * what a loader returns is never saved.
 */
import { useMemo } from 'react';

import { bodyweightOn, isBodyweightLift, withBodyweight } from '@/lib/bodyweight';
import { toLocalDate } from '@/lib/dates';
import type { BodyweightLog, Exercise, Session } from '@/lib/types';
import { useData } from '@/stores/data';

/** A session with the bodyweight added to its bodyweight lifts. */
export type Loader = (s: Session) => Session;

export function loaderOf(
  exercises: Record<string, Exercise>,
  bodyweights: Record<string, BodyweightLog>,
): Loader {
  const logs = Object.values(bodyweights);
  const isBw = (id: string) => isBodyweightLift(exercises[id]?.name);
  return (s) => withBodyweight(s, isBw, (day) => bodyweightOn(logs, day));
}

/** The loader for code outside React (workout actions). */
export function currentLoader(): Loader {
  const { exercises, bodyweights } = useData.getState();
  return loaderOf(exercises, bodyweights);
}

export function useLoader(): Loader {
  const exercises = useData((s) => s.exercises);
  const bodyweights = useData((s) => s.bodyweights);
  return useMemo(() => loaderOf(exercises, bodyweights), [exercises, bodyweights]);
}

/** My bodyweight today (the latest log), or null before the first weigh-in. */
export function useBodyweightToday(): number | null {
  const bodyweights = useData((s) => s.bodyweights);
  return useMemo(
    () => bodyweightOn(Object.values(bodyweights), toLocalDate(new Date())),
    [bodyweights],
  );
}
