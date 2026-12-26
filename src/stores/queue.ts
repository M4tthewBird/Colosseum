/**
 * Offline write queue. Every mutation of the user's own data lands here first and is flushed
 * to Supabase in order (see src/lib/sync.ts). Items are keyed by table + id, so a newer write
 * of the same row replaces the waiting one in place and keeps the original order. An item the
 * server refused is kept but set aside (`failed`), so it cannot hold up the rest.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { isDemo } from '@/lib/supabase';
import { lazyStorage } from '@/lib/storage';

export type SyncTable =
  | 'profiles'
  | 'profile_private'
  | 'programs'
  | 'program_days'
  | 'program_exercises'
  | 'workout_sessions'
  | 'set_entries'
  | 'bodyweight_logs'
  | 'body_measurements'
  | 'exercises'
  | 'exercise_prefs'
  | 'session_ratings'
  | 'user_badges'
  | 'gym_visits'
  | 'game_days'
  | 'game_carry';

/** Primary-key column per table (all single-column). */
export const PK: Record<SyncTable, string> = {
  profiles: 'id',
  profile_private: 'user_id',
  programs: 'id',
  program_days: 'id',
  program_exercises: 'id',
  workout_sessions: 'id',
  set_entries: 'id',
  bodyweight_logs: 'id',
  body_measurements: 'id',
  exercises: 'id',
  exercise_prefs: 'id',
  session_ratings: 'session_id',
  user_badges: 'id',
  gym_visits: 'id',
  game_days: 'id',
  game_carry: 'id',
};

export interface QueueItem {
  key: string;
  table: SyncTable;
  op: 'upsert' | 'delete';
  id: string;
  row?: Record<string, unknown>;
  /** Why the server refused it. Tried again when the app opens, or from Settings. */
  failed?: string;
}

interface QueueState {
  items: QueueItem[];
  lastError: string | null;
  enqueue: (items: Omit<QueueItem, 'key'>[]) => void;
  /**
   * Takes out items that reached the server. It goes by the item itself, not by its key: a row
   * written again while the old version was on its way is a new item, and it stays to be sent.
   */
  remove: (sent: QueueItem[]) => void;
  /** Drops waiting writes by key, whatever they hold (their parent row is being deleted). */
  drop: (keys: string[]) => void;
  /** Drops the waiting writes of a workout's sets and rating (the workout is being deleted). */
  dropForSession: (sessionId: string) => void;
  /** Sets refused items aside. One written again meanwhile gets its own chance (see remove). */
  markFailed: (refused: QueueItem[], reason: string) => void;
  retryFailed: () => void;
  discardFailed: () => void;
  setError: (e: string | null) => void;
  clear: () => void;
}

export const useQueue = create<QueueState>()(
  persist(
    (set) => ({
      items: [],
      lastError: null,
      enqueue: (incoming) => {
        if (isDemo) return;
        set((s) => {
          const items = [...s.items];
          for (const it of incoming) {
            const key = `${it.table}:${it.id}`;
            const item = { ...it, key };
            const i = items.findIndex((x) => x.key === key);
            if (i >= 0) items[i] = item;
            else items.push(item);
          }
          return { items };
        });
      },
      remove: (sent) => set((s) => ({ items: s.items.filter((x) => !sent.includes(x)) })),
      drop: (keys) =>
        set((s) => {
          const gone = new Set(keys);
          return { items: s.items.filter((x) => !gone.has(x.key)) };
        }),
      dropForSession: (sessionId) =>
        set((s) => ({ items: s.items.filter((x) => x.row?.session_id !== sessionId) })),
      markFailed: (refused, failed) =>
        set((s) => ({
          items: s.items.map((x) => (refused.includes(x) ? { ...x, failed } : x)),
        })),
      retryFailed: () =>
        set((s) =>
          s.items.some((x) => x.failed)
            ? {
                items: s.items.map((x) => {
                  // The others stay the same objects: one of them may be on its way right now.
                  if (!x.failed) return x;
                  const { failed: _failed, ...again } = x;
                  return again;
                }),
              }
            : s,
        ),
      discardFailed: () =>
        set((s) => ({ items: s.items.filter((x) => !x.failed), lastError: null })),
      setError: (lastError) => set({ lastError }),
      clear: () => set({ items: [], lastError: null }),
    }),
    { name: 'colosseum-queue', storage: lazyStorage() },
  ),
);

/** Ids with writes that have not reached the server yet. */
export function usePendingIds(): Set<string> {
  const items = useQueue((s) => s.items);
  return new Set(items.map((i) => i.id));
}
