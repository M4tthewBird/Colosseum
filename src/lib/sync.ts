/**
 * Flushes the offline queue to Supabase: in order, batched per table and operation, with
 * upserts on the primary key so sending twice is safe. A connection or server problem retries
 * with backoff. A row the server refuses is set aside so the rest still gets through, and is tried
 * again later. Data is never dropped without the user deciding to.
 */
import NetInfo from '@react-native-community/netinfo';
import { AppState, Platform } from 'react-native';

import { PK, useQueue, type QueueItem, type SyncTable } from '@/stores/queue';
import { isServer } from './storage';
import { isDemo, supabase } from './supabase';

let flushing = false;
/** "table.column" pairs the live database does not have yet (see supabase/updates). */
const missingColumns = new Set<string>();

function withoutMissing(table: string, row: Record<string, unknown>): Record<string, unknown> {
  if (missingColumns.size === 0) return row;
  return Object.fromEntries(
    Object.entries(row).filter(([k]) => !missingColumns.has(`${table}.${k}`)),
  );
}

export interface ParentRow {
  table: SyncTable;
  row: Record<string, unknown>;
}
/**
 * The rows that must be on the server before this one, outermost first (row-level security checks
 * them): a set's workout, a program day's program, a program exercise's program and day. Null when
 * the row itself or one of them is gone (deleted on this device), undefined when that is not known.
 * Registered by the data store, which imports this file.
 */
type ParentLookup = (item: QueueItem) => ParentRow[] | null | undefined;
let parentsOf: ParentLookup = () => undefined;
export function setParentLookup(fn: ParentLookup): void {
  parentsOf = fn;
}

/** Told about every write the server refuses and that is set aside (error reports). */
type RefusedListener = (item: QueueItem, message: string) => void;
let onRefused: RefusedListener = () => {};
export function setRefusedListener(fn: RefusedListener): void {
  onRefused = fn;
}

function setAside(item: QueueItem, message: string) {
  useQueue.getState().markFailed([item], message);
  onRefused(item, message);
}

/**
 * A row the server refused because it cannot see what it belongs to (a set without its workout, a
 * day without its program). Deleted here: the write is dropped, the parent took its rows with it.
 * Still here: the parent goes up again, then the row. True when the item is settled (gone from the
 * queue).
 */
async function settleOrphan(item: QueueItem, message: string): Promise<boolean> {
  if (item.op !== 'upsert' || !/row-level security/i.test(message)) return false;
  const parents = parentsOf(item);
  if (parents === null) {
    console.warn('[sync] dropped a write for something deleted', item.key);
    useQueue.getState().remove([item]);
    return true;
  }
  if (!parents?.length) return false;
  for (const p of parents) {
    const up = await supabase
      .from(p.table)
      .upsert([withoutMissing(p.table, p.row)], { onConflict: PK[p.table] });
    if (up.error) return false;
  }
  const again = await send(item.table, item.op, [item]);
  if (again.error) return false;
  useQueue.getState().remove([item]);
  return true;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let backoffMs = 2000;
let online = true;

export function scheduleFlush(delayMs = 800): void {
  if (isDemo || isServer) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, delayMs);
}

/**
 * The server looked at the row and said no (a broken rule, not allowed). Waiting will not change
 * that. No answer, an expired sign-in, too many requests or a server error can all pass.
 */
export function isRefused(status: number): boolean {
  return status >= 400 && status < 500 && ![401, 408, 429].includes(status);
}

/** Groups consecutive items with the same table and operation. */
function batches(items: QueueItem[]): QueueItem[][] {
  const out: QueueItem[][] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last[0].table === it.table && last[0].op === it.op && last.length < 200)
      last.push(it);
    else out.push([it]);
  }
  return out;
}

async function send(table: SyncTable, op: QueueItem['op'], batch: QueueItem[]) {
  return op === 'upsert'
    ? await supabase.from(table).upsert(
        batch.map((b) => withoutMissing(table, b.row ?? {})),
        { onConflict: PK[table] },
      )
    : await supabase
        .from(table)
        .delete()
        .in(
          PK[table],
          batch.map((b) => b.id),
        );
}

export async function flush(): Promise<void> {
  if (isDemo || isServer || flushing || !online) return;
  // Taken before the first wait, or two flushes started together would both send everything.
  flushing = true;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    // Items can be added while we flush; loop until the queue is empty.
    for (;;) {
      const items = useQueue.getState().items.filter((i) => !i.failed);
      if (items.length === 0) break;
      let batch = batches(items)[0];
      const { table, op } = batch[0];
      // Only one program can be active. A queued "make it active" can sit before the
      // "make the old one inactive" (the queue replaces items in place), so programs that
      // become inactive always go first.
      if (table === 'programs' && op === 'upsert' && batch.some((b) => b.row?.is_active)) {
        const inactive = items.filter(
          (x) => x.table === 'programs' && x.op === 'upsert' && !x.row?.is_active,
        );
        if (inactive.length > 0) batch = inactive;
      }
      const res = await send(table, op, batch);
      const missing = res.error?.message.match(/Could not find the '(\w+)' column/)?.[1];
      if (op === 'upsert' && missing) {
        // The live database is behind the app (an update SQL has not run yet).
        console.warn(`[sync] ${table}.${missing} is missing in the database; syncing without it`);
        missingColumns.add(`${table}.${missing}`);
        continue;
      }
      if (res.error && !isRefused(res.status))
        throw new Error(`${table} ${op}: ${res.error.message}`);
      if (res.error && batch.length === 1) {
        if (await settleOrphan(batch[0], res.error.message)) continue;
        console.warn('[sync] refused, set aside', batch[0].key, res.error.message);
        setAside(batch[0], res.error.message);
        continue;
      }
      if (res.error) {
        // One bad row fails its whole batch: send them one by one to find it.
        for (const item of batch) {
          const one = await send(table, op, [item]);
          if (one.error && !isRefused(one.status))
            throw new Error(`${table} ${op}: ${one.error.message}`);
          if (one.error) {
            if (!(await settleOrphan(item, one.error.message))) setAside(item, one.error.message);
          } else useQueue.getState().remove([item]);
        }
        continue;
      }
      useQueue.getState().remove(batch);
    }
    const refused = useQueue.getState().items.find((i) => i.failed);
    useQueue.getState().setError(refused?.failed ?? null);
    backoffMs = 2000;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn('[sync] flush failed, will retry', msg);
    useQueue.getState().setError(msg);
    backoffMs = Math.min(backoffMs * 2, 5 * 60 * 1000);
    scheduleFlush(backoffMs);
  } finally {
    flushing = false;
  }
}

/**
 * Pushes the queue and waits (up to timeoutMs) until nothing for this row is waiting any more.
 * True once it is on the server. For writes that need the row to exist there first.
 */
export async function syncRow(table: string, id: string, timeoutMs = 6000): Promise<boolean> {
  const waiting = () => useQueue.getState().items.find((i) => i.table === table && i.id === id);
  const inLine = () => {
    const item = waiting();
    return !!item && !item.failed;
  };
  const end = Date.now() + timeoutMs;
  while (inLine() && Date.now() < end) {
    // Returns at once while another flush runs; then just wait for that one.
    await flush();
    if (inLine()) await new Promise((r) => setTimeout(r, 300));
  }
  return !waiting();
}

/**
 * Sends everything that is waiting, also what was refused before, and says how much could not go.
 * For moments when what is left would be lost (signing out). Gives up after `timeoutMs`.
 */
export async function syncAll(timeoutMs = 6000): Promise<number> {
  const queue = useQueue.getState;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const end = Date.now() + timeoutMs;
  queue().retryFailed();
  while (online && queue().items.some((i) => !i.failed) && Date.now() < end) {
    // Returns at once while another flush runs; then just wait for that one.
    await Promise.race([flush(), sleep(end - Date.now())]);
    if (queue().lastError) break;
    if (queue().items.some((i) => !i.failed)) await sleep(200);
  }
  return queue().items.length;
}

/** Sends everything again, also what the server refused before. */
export function retrySync(): Promise<void> {
  useQueue.getState().retryFailed();
  return flush();
}

/** Starts the online/offline listeners. Call once from the root layout. */
export function startSync(): () => void {
  if (isDemo || isServer) return () => {};
  // On the web NetInfo also checks the internet with a request to "/" of the domain, which on
  // GitHub Pages is not this app (404), so it asked again every 5 s for as long as the app was
  // open. Syncing only needs isConnected (the browser's online state), so that check is off.
  if (Platform.OS === 'web') NetInfo.configure({ reachabilityShouldRun: () => false });
  const unsubNet = NetInfo.addEventListener((state) => {
    const was = online;
    online = state.isConnected !== false;
    if (online && !was) scheduleFlush(200);
  });
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') scheduleFlush(200);
  });
  // A refusal may be gone by the next time the app opens (an update reached the database).
  const unsubHydrated = useQueue.persist.onFinishHydration(() => useQueue.getState().retryFailed());
  if (useQueue.persist.hasHydrated()) useQueue.getState().retryFailed();
  scheduleFlush(500);
  return () => {
    unsubHydrated();
    unsubNet();
    sub.remove();
  };
}
