import { useQueue, type QueueItem } from '@/stores/queue';
import { flush, isRefused, retrySync, setParentLookup, setRefusedListener, syncRow } from './sync';

type Result = { error: { message: string } | null; status: number };
/** Decides the answer for each request, from the ids in it. */
let answer: (ids: string[]) => Result = () => ({ error: null, status: 201 });
const requests: string[][] = [];
/** Every request with its table and operation, in order. */
const mockCalls: string[] = [];
/** Every row sent, in order. */
const mockRows: Record<string, unknown>[] = [];

jest.mock('react-native', () => ({ AppState: { addEventListener: jest.fn() } }), { virtual: true });
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn() }), {
  virtual: true,
});
jest.mock('./storage', () => ({
  isServer: false,
  safeStorage: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
  lazyStorage: () => ({
    getItem: async () => null,
    setItem: () => {},
    removeItem: async () => {},
  }),
}));
jest.mock('./supabase', () => ({
  isDemo: false,
  supabase: {
    auth: { getSession: async () => ({ data: { session: {} } }) },
    from: (table: string) => ({
      upsert: async (rows: { id: string }[]) => {
        const ids = rows.map((r) => r.id);
        requests.push(ids);
        mockRows.push(...rows);
        mockCalls.push(`${table} upsert ${ids.join(',')}`);
        return answer(ids);
      },
      delete: () => ({
        in: async (_column: string, ids: string[]) => {
          mockCalls.push(`${table} delete ${ids.join(',')}`);
          return answer(ids);
        },
      }),
    }),
  },
}));

const item = (id: string): Omit<QueueItem, 'key'> => ({
  table: 'set_entries',
  op: 'upsert',
  id,
  row: { id },
});
const left = () => useQueue.getState().items.map((i) => [i.id, i.failed ?? null]);
const refuse = (bad: string) => (ids: string[]) =>
  ids.includes(bad)
    ? { error: { message: `no ${bad}` }, status: 400 }
    : { error: null, status: 201 };

beforeEach(() => {
  useQueue.setState({ items: [], lastError: null });
  requests.length = 0;
  mockRows.length = 0;
  mockCalls.length = 0;
  answer = () => ({ error: null, status: 201 });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
afterEach(() => {
  jest.useRealTimers();
  setParentLookup(() => undefined);
});

describe('isRefused', () => {
  it.each([400, 403, 404, 409])('%i will not pass by waiting', (status) => {
    expect(isRefused(status)).toBe(true);
  });
  it.each([0, 401, 408, 429, 500, 503])('%i can pass', (status) => {
    expect(isRefused(status)).toBe(false);
  });
});

describe('flush', () => {
  it('sends everything and empties the queue', async () => {
    useQueue.getState().enqueue([item('a'), item('b')]);
    await flush();
    expect(left()).toEqual([]);
    expect(requests).toEqual([['a', 'b']]);
  });

  it('one refused row does not hold up the rest', async () => {
    useQueue.getState().enqueue([item('a'), item('bad'), item('c')]);
    answer = refuse('bad');
    await flush();
    expect(left()).toEqual([['bad', 'no bad']]);
    expect(useQueue.getState().lastError).toBe('no bad');
  });

  it('later writes go through past a refused row', async () => {
    useQueue.getState().enqueue([item('bad')]);
    answer = refuse('bad');
    await flush();
    useQueue.getState().enqueue([item('new')]);
    requests.length = 0;
    await flush();
    expect(requests).toEqual([['new']]);
    expect(left()).toEqual([['bad', 'no bad']]);
  });

  it('keeps everything waiting when there is no connection', async () => {
    useQueue.getState().enqueue([item('a'), item('b')]);
    answer = () => ({ error: { message: 'Failed to fetch' }, status: 0 });
    await flush();
    expect(left()).toEqual([
      ['a', null],
      ['b', null],
    ]);
    expect(useQueue.getState().lastError).toContain('Failed to fetch');
  });

  it('losing the connection while finding the bad row marks nothing wrongly', async () => {
    useQueue.getState().enqueue([item('a'), item('b')]);
    answer = (ids) =>
      ids.length > 1
        ? { error: { message: 'no' }, status: 400 }
        : { error: { message: 'Failed to fetch' }, status: 0 };
    await flush();
    expect(left()).toEqual([
      ['a', null],
      ['b', null],
    ]);
  });

  it('a new write of a refused row gets a fresh chance', async () => {
    useQueue.getState().enqueue([item('bad')]);
    answer = refuse('bad');
    await flush();
    answer = () => ({ error: null, status: 201 });
    useQueue.getState().enqueue([item('bad')]);
    await flush();
    expect(left()).toEqual([]);
    expect(useQueue.getState().lastError).toBeNull();
  });

  it('retrySync tries refused rows again', async () => {
    useQueue.getState().enqueue([item('bad')]);
    answer = refuse('bad');
    await flush();
    answer = () => ({ error: null, status: 201 });
    await retrySync();
    expect(left()).toEqual([]);
  });

  it('discarding removes only the refused rows', async () => {
    useQueue.getState().enqueue([item('bad')]);
    answer = refuse('bad');
    await flush();
    useQueue.getState().enqueue([item('good')]);
    useQueue.getState().discardFailed();
    expect(left()).toEqual([['good', null]]);
  });
});

describe('writes made while the queue is being sent', () => {
  const row = (id: string, kg: number): Omit<QueueItem, 'key'> => ({
    table: 'set_entries',
    op: 'upsert',
    id,
    row: { id, weight_kg: kg },
  });

  it('a set changed while its old numbers were on the way is sent again', async () => {
    useQueue.getState().enqueue([row('s1', 82)]);
    let first = true;
    answer = () => {
      // "82" is on its way; the user goes on typing "82.5".
      if (first) useQueue.getState().enqueue([row('s1', 82.5)]);
      first = false;
      return { error: null, status: 201 };
    };
    await flush();
    expect(mockRows.map((r) => r.weight_kg)).toEqual([82, 82.5]);
    expect(left()).toEqual([]);
  });

  it('the new version of a row is not blamed for what was wrong with the old one', async () => {
    useQueue.getState().enqueue([row('s1', 5000)]);
    let first = true;
    answer = () => {
      if (!first) return { error: null, status: 201 };
      first = false;
      useQueue.getState().enqueue([row('s1', 50)]);
      return { error: { message: 'over the weight cap' }, status: 400 };
    };
    await flush();
    expect(mockRows.map((r) => r.weight_kg)).toEqual([5000, 50]);
    expect(left()).toEqual([]);
    expect(useQueue.getState().lastError).toBeNull();
  });

  it('two flushes started at once send everything once', async () => {
    useQueue.getState().enqueue([item('a'), item('b')]);
    await Promise.all([flush(), flush()]);
    expect(requests).toEqual([['a', 'b']]);
  });
});

describe('syncRow', () => {
  it('stops waiting as soon as the row is refused', async () => {
    useQueue.getState().enqueue([item('bad')]);
    answer = refuse('bad');
    await expect(syncRow('set_entries', 'bad', 60000)).resolves.toBe(false);
  });
});

describe('sets of a workout the server cannot see', () => {
  const RLS = 'new row violates row-level security policy for table "set_entries"';
  const setOf = (id: string, session: string): Omit<QueueItem, 'key'> => ({
    table: 'set_entries',
    op: 'upsert',
    id,
    row: { id, session_id: session },
  });
  /** Refuses the sets until their workout has been sent. */
  const needsWorkout = (sets: string[], workout: string) => {
    let sent = false;
    return (ids: string[]) => {
      if (ids.includes(workout)) sent = true;
      return !sent && ids.some((i) => sets.includes(i))
        ? { error: { message: RLS }, status: 403 }
        : { error: null, status: 201 };
    };
  };

  it('drops them when the workout was deleted here', async () => {
    setParentLookup(() => null);
    useQueue.getState().enqueue([setOf('s1', 'w1'), setOf('s2', 'w1'), item('c')]);
    answer = needsWorkout(['s1', 's2'], 'w1');
    await flush();
    expect(left()).toEqual([]);
    expect(useQueue.getState().lastError).toBeNull();
  });

  it('sends the workout again when it is still here, then the sets', async () => {
    setParentLookup((it) => [
      { table: 'workout_sessions', row: { id: String(it.row?.session_id) } },
    ]);
    useQueue.getState().enqueue([setOf('s1', 'w1')]);
    answer = needsWorkout(['s1'], 'w1');
    await flush();
    expect(left()).toEqual([]);
    expect(requests).toEqual([['s1'], ['w1'], ['s1']]);
  });

  it('sets them aside as before while it is not known', async () => {
    useQueue.getState().enqueue([setOf('s1', 'w1')]);
    answer = needsWorkout(['s1'], 'w1');
    await flush();
    expect(left()).toEqual([['s1', RLS]]);
  });

  it('leaves other refusals alone', async () => {
    setParentLookup(() => null);
    useQueue.getState().enqueue([setOf('bad', 'w1')]);
    answer = refuse('bad');
    await flush();
    expect(left()).toEqual([['bad', 'no bad']]);
  });

  it('deleting a workout drops its waiting sets', () => {
    useQueue.getState().enqueue([setOf('s1', 'w1'), setOf('s2', 'w2')]);
    useQueue.getState().dropForSession('w1');
    expect(left()).toEqual([['s2', null]]);
  });
});

describe('error reports', () => {
  afterEach(() => setRefusedListener(() => {}));

  it('hears about every write set aside, and only those', async () => {
    const heard: [string, string][] = [];
    setRefusedListener((it, message) => heard.push([it.id, message]));
    useQueue.getState().enqueue([item('a'), item('bad'), item('c')]);
    answer = refuse('bad');
    await flush();
    expect(heard).toEqual([['bad', 'no bad']]);
  });

  it('hears nothing about a set of a deleted workout that was dropped', async () => {
    const heard: string[] = [];
    setRefusedListener((it) => heard.push(it.id));
    setParentLookup(() => null);
    useQueue
      .getState()
      .enqueue([
        { table: 'set_entries', op: 'upsert', id: 's1', row: { id: 's1', session_id: 'w1' } },
      ]);
    answer = () => ({ error: { message: 'violates row-level security policy' }, status: 403 });
    await flush();
    expect(heard).toEqual([]);
  });
});

describe('flush order', () => {
  it('never sends a delete as part of an upsert', async () => {
    useQueue
      .getState()
      .enqueue([item('a'), { table: 'set_entries', op: 'delete', id: 'gone' }, item('c')]);
    await flush();
    expect(mockCalls).toEqual([
      'set_entries upsert a',
      'set_entries delete gone',
      'set_entries upsert c',
    ]);
    expect(left()).toEqual([]);
  });

  it('makes the old program inactive before the new one becomes active', async () => {
    useQueue.getState().enqueue([
      { table: 'programs', op: 'upsert', id: 'new', row: { id: 'new', is_active: true } },
      { table: 'programs', op: 'upsert', id: 'old', row: { id: 'old', is_active: false } },
    ]);
    await flush();
    expect(mockCalls).toEqual(['programs upsert old', 'programs upsert new']);
  });
});
