import type { Session, SetEntry } from '@/lib/types';
import { useData } from '@/stores/data';
import { useQueue } from '@/stores/queue';
import { pullAll } from './pull';

type Row = Record<string, unknown>;
/** The server's tables. */
const mockDb: Record<string, Row[]> = {};
/** Runs once while the pull is under way: after the server has answered for `table`. */
let mockDuring: { table: string; run: () => void } | null = null;
/** How many rows each table was asked for. */
const mockRead: Record<string, number> = {};

jest.mock('react-native', () => ({ AppState: { addEventListener: jest.fn() }, Platform: {} }), {
  virtual: true,
});
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn() }), {
  virtual: true,
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'random' }), { virtual: true });
jest.mock('@/lib/storage', () => ({
  isServer: false,
  safeStorage: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
  lazyStorage: () => ({
    getItem: async () => null,
    setItem: () => {},
    removeItem: async () => {},
  }),
}));
jest.mock('@/lib/supabase', () => ({
  isDemo: false,
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
    // Answers like PostgREST: at most 1000 rows, sorted and after a key when asked.
    from: (table: string) => {
      let rows = [...(mockDb[table] ?? [])];
      const q = {
        select: () => q,
        or: () => q,
        eq: (col: string, v: string) => {
          if (!col.includes('.')) rows = rows.filter((r) => r[col] === v);
          return q;
        },
        in: (col: string, list: string[]) => {
          rows = rows.filter((r) => list.includes(String(r[col])));
          return q;
        },
        gt: (col: string, v: string) => {
          rows = rows.filter((r) => String(r[col]) > v);
          return q;
        },
        order: (col: string) => ({
          limit: async (n: number) => {
            rows.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1));
            const data = rows.slice(0, Math.min(n, 1000)).map((r) => ({ ...r }));
            mockRead[table] = (mockRead[table] ?? 0) + data.length;
            if (mockDuring?.table === table) {
              const { run } = mockDuring;
              mockDuring = null;
              run();
            }
            return { data, error: null };
          },
        }),
      };
      return q;
    },
  },
}));

const ME = 'me';
const T0 = '2026-12-01T10:00:00.000Z';

function serverHas(workouts: number, setsEach: number) {
  for (const k of Object.keys(mockDb)) delete mockDb[k];
  mockDb.profiles = [{ id: ME, username: 'me', display_name: 'Me' }];
  mockDb.workout_sessions = [];
  mockDb.set_entries = [];
  for (let w = 0; w < workouts; w++) {
    const id = `w${String(w).padStart(4, '0')}`;
    mockDb.workout_sessions.push({
      id,
      user_id: ME,
      name: 'Push',
      started_at: T0,
      finished_at: T0,
      updated_at: T0,
      set_count: setsEach,
      volume_kg: '1',
      pr_count: 0,
    });
    for (let s = 1; s <= setsEach; s++)
      mockDb.set_entries.push({
        // Not in the order of the workouts, as random ids are not.
        id: `${String((w * 7919 + s * 104729) % 1000003).padStart(7, '0')}-${id}-${s}`,
        session_id: id,
        exercise_id: 'bench',
        exercise_position: 0,
        set_number: s,
        weight_kg: '80.00',
        reps: 8,
        done: true,
        is_pr: false,
        updated_at: T0,
      });
  }
}
const here = () => useData.getState();
const setsHere = () => Object.values(here().sessions).flatMap((s) => s.sets);

beforeEach(() => {
  useQueue.setState({ items: [], lastError: null });
  here().reset();
  useData.setState({ userId: ME, hydrated: true });
  for (const k of Object.keys(mockRead)) delete mockRead[k];
  mockDuring = null;
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
afterEach(() => jest.useRealTimers());

it('brings every set of a long history, not just the first 1000', async () => {
  serverHas(130, 20);
  await pullAll(ME);
  expect(setsHere()).toHaveLength(2600);
  expect(Object.values(here().sessions).every((s) => s.sets.length === 20)).toBe(true);
  expect(
    here()
      .sessions.w0000.sets.map((s) => s.set_number)
      .slice(0, 3),
  ).toEqual([1, 2, 3]);
  expect(here().sessions.w0000.sets[0].weight_kg).toBe(80);
});

it('the next time reads only the sets of workouts that changed', async () => {
  serverHas(130, 20);
  await pullAll(ME);
  mockRead.set_entries = 0;
  await pullAll(ME);
  expect(mockRead.set_entries).toBe(0);
  expect(setsHere()).toHaveLength(2600);

  // Edited on another phone.
  Object.assign(mockDb.workout_sessions[5], { updated_at: '2026-12-02T10:00:00.000Z' });
  const changed = mockDb.set_entries.find((s) => s.session_id === 'w0005')!;
  changed.weight_kg = '85.00';
  await pullAll(ME);
  expect(mockRead.set_entries).toBe(20);
  expect(here().sessions.w0005.sets.some((s) => s.weight_kg === 85)).toBe(true);
});

it('a workout whose sets are missing here is read again', async () => {
  serverHas(3, 5);
  await pullAll(ME);
  const cut = here().sessions.w0001;
  useData.setState({
    sessions: { ...here().sessions, w0001: { ...cut, sets: cut.sets.slice(0, 2) } },
  });
  await pullAll(ME);
  expect(here().sessions.w0001.sets).toHaveLength(5);
});

const open = (id: string): Session => ({
  id,
  user_id: ME,
  program_day_id: null,
  name: 'Now',
  started_at: T0,
  finished_at: null,
  volume_kg: 0,
  set_count: 0,
  pr_count: 0,
  updated_at: T0,
  sets: [
    {
      id: 'now-1',
      session_id: id,
      exercise_id: 'bench',
      exercise_position: 0,
      set_number: 1,
      weight_kg: 80,
      reps: 8,
      done: false,
      is_pr: false,
      updated_at: T0,
    } as SetEntry,
  ],
});

describe('changes made while it runs', () => {
  const sent = () => useQueue.setState({ items: [] });

  it('a set ticked and already sent stays ticked', async () => {
    serverHas(2, 3);
    here().putSession(open('live'));
    sent();
    mockDb.workout_sessions.push({ ...open('live'), sets: undefined });
    mockDb.set_entries.push({ ...open('live').sets[0] });
    mockDuring = {
      table: 'set_entries',
      run: () => {
        const s = here().sessions.live;
        here().putSession({ ...s, sets: [{ ...s.sets[0], done: true }] });
        sent();
      },
    };
    await pullAll(ME);
    expect(here().sessions.live.sets[0].done).toBe(true);
  });

  it('a write still waiting when it began counts too', async () => {
    serverHas(2, 3);
    await pullAll(ME);
    const s = here().sessions.w0001;
    here().putSession({ ...s, name: 'Renamed' });
    mockDuring = { table: 'workout_sessions', run: sent };
    await pullAll(ME);
    expect(here().sessions.w0001.name).toBe('Renamed');
  });

  it('a deleted workout does not come back', async () => {
    serverHas(3, 3);
    await pullAll(ME);
    mockDuring = {
      table: 'workout_sessions',
      run: () => {
        here().deleteSession('w0001');
        sent();
      },
    };
    await pullAll(ME);
    expect(Object.keys(here().sessions).sort()).toEqual(['w0000', 'w0002']);
  });

  it('signing out leaves nothing behind', async () => {
    serverHas(3, 3);
    mockDuring = { table: 'workout_sessions', run: () => here().reset() };
    await pullAll(ME);
    expect(here().profile).toBeNull();
    expect(here().sessions).toEqual({});
  });
});

it('an empty answer (the sign-in did not hold) does not wipe the device', async () => {
  serverHas(3, 3);
  await pullAll(ME);
  for (const k of Object.keys(mockDb)) mockDb[k] = [];
  await expect(pullAll(ME)).rejects.toThrow();
  expect(Object.keys(here().sessions)).toHaveLength(3);
});

it('what the server no longer has goes', async () => {
  serverHas(3, 3);
  await pullAll(ME);
  mockDb.workout_sessions = mockDb.workout_sessions.filter((s) => s.id !== 'w0002');
  await pullAll(ME);
  expect(Object.keys(here().sessions).sort()).toEqual(['w0000', 'w0001']);
});
