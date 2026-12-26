import { useMemo } from 'react';

import { upNextDay } from '@/lib/programs';
import { finished } from '@/lib/stats';
import type { Program, ProgramDay, Session } from '@/lib/types';
import { useData } from '@/stores/data';

let seen: Record<string, Session> | null = null;
let list: Session[] = [];

/**
 * Finished workouts, newest first: the same array until one of them changes. A running workout
 * changes with every tick and keystroke, and the screens under it (XP, badges, streaks) would
 * otherwise work the whole history through again each time.
 */
function finishedOf(sessions: Record<string, Session>): Session[] {
  if (sessions !== seen) {
    seen = sessions;
    const next = finished(Object.values(sessions));
    if (next.length !== list.length || next.some((s, i) => s !== list[i])) list = next;
  }
  return list;
}

export function useFinishedSessions(): Session[] {
  return useData((s) => finishedOf(s.sessions));
}

export function useActiveProgram(): Program | null {
  const programs = useData((s) => s.programs);
  return useMemo(() => Object.values(programs).find((p) => p.is_active) ?? null, [programs]);
}

export function useUpNext(): { program: Program | null; day: ProgramDay | null } {
  const program = useActiveProgram();
  const sessions = useFinishedSessions();
  return useMemo(() => {
    if (!program) return { program: null, day: null };
    return { program, day: upNextDay(program, sessions) };
  }, [program, sessions]);
}

export function exerciseName(id: string): string {
  return useData.getState().exercises[id]?.name ?? 'Exercise';
}
