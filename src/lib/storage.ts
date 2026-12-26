import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import type { PersistStorage } from 'zustand/middleware';

/** True while the web build is being pre-rendered in Node (no window, no storage). */
export const isServer = Platform.OS === 'web' && typeof window === 'undefined';

/**
 * Writes are coalesced: the persisted stores serialize everything on each change (every
 * keystroke in a set row), so only the latest value per key is written, at most every 400 ms.
 * Pending writes are flushed when the app is hidden or closed, so nothing is lost.
 */
const WRITE_DELAY = 400;
/** What waits to be written: text, or (lazyStorage) how to make it when the time comes. */
type Pending = string | (() => string);
const pending = new Map<string, Pending>();
const textOf = (p: Pending) => (typeof p === 'string' ? p : p());
let timer: ReturnType<typeof setTimeout> | null = null;

export function flushStorage(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const entries = [...pending.entries()];
  pending.clear();
  return Promise.all(entries.map(([k, v]) => AsyncStorage.setItem(k, textOf(v)))).then(
    () => undefined,
  );
}

function queueWrite(key: string, value: Pending): void {
  pending.set(key, value);
  if (!timer) timer = setTimeout(() => void flushStorage(), WRITE_DELAY);
}

if (!isServer) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => void flushStorage());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flushStorage();
    });
  } else {
    AppState.addEventListener('change', (s) => {
      if (s !== 'active') void flushStorage();
    });
  }
}

/** AsyncStorage that is a no-op during static rendering. Works on web (localStorage) and native. */
export const safeStorage = {
  getItem: (key: string): Promise<string | null> => {
    if (isServer) return Promise.resolve(null);
    const queued = pending.get(key);
    return queued !== undefined ? Promise.resolve(textOf(queued)) : AsyncStorage.getItem(key);
  },
  setItem: (key: string, value: string): Promise<void> => {
    if (!isServer) queueWrite(key, value);
    return Promise.resolve();
  },
  removeItem: (key: string): Promise<void> => {
    if (isServer) return Promise.resolve();
    pending.delete(key);
    return AsyncStorage.removeItem(key);
  },
};

/**
 * The same for the persisted stores, which hand over their whole state on every change. Turning a
 * year of workouts into text takes longer than a keystroke should, so that waits for the write
 * too. States are never changed in place, so keeping the object until then is safe.
 */
export function lazyStorage<S>(): PersistStorage<S> {
  return {
    getItem: async (name) => {
      const text = await safeStorage.getItem(name);
      return text === null ? null : (JSON.parse(text) as { state: S; version?: number });
    },
    setItem: (name, value) => {
      if (!isServer) queueWrite(name, () => JSON.stringify(value));
    },
    removeItem: (name) => safeStorage.removeItem(name),
  };
}
