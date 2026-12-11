/**
 * Bodyweight and body measurements are private (CLAUDE.md): only the owner reads them, and the
 * Arena only ever shows a DOTS score. This runs the real supabase/schema.sql in PGlite (Postgres
 * in WebAssembly) with stand-ins for what Supabase provides (auth.uid(), the anon and
 * authenticated roles, storage), then checks the rules as two friends, A and B, would meet them.
 */
import fs from 'node:fs';
import path from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

import { dots, e1rm } from '@/lib/formulas';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const BENCH = '00000000-0000-4000-8000-0000000000e1';

/** What Supabase has before our schema runs. */
const SUPABASE = `
create schema auth; create schema storage; create schema extensions;
create extension pgcrypto with schema extensions;
set search_path to public, extensions;
create role anon nologin; create role authenticated nologin;
grant usage on schema public, auth, storage, extensions to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
create table auth.users (id uuid primary key, email text, encrypted_password text,
                         updated_at timestamptz, raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text,
                              name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
`;

/** A has a bodyweight, measurements and height; both have a bench press. */
const DATA = `
insert into auth.users (id) values ('${A}'), ('${B}');
insert into profiles (id, username, display_name, sex) values
  ('${A}', 'anna', 'Anna', 'male'), ('${B}', 'bara', 'Bara', 'male');
insert into friendships (requester_id, addressee_id, status) values ('${A}', '${B}', 'accepted');
insert into exercises (id, name) values ('${BENCH}', 'Bench Press');
insert into bodyweight_logs (id, user_id, logged_on, weight_kg) values
  (gen_random_uuid(), '${A}', '2026-11-01', 84.0), (gen_random_uuid(), '${A}', '2026-12-01', 80.0),
  (gen_random_uuid(), '${B}', '2026-12-01', 90.0);
insert into body_measurements (id, user_id, logged_on, chest_cm) values
  (gen_random_uuid(), '${A}', '2026-12-01', 104.5);
insert into profile_private (user_id, height_cm) values ('${A}', 181.0);
insert into workout_sessions (id, user_id, name, started_at, finished_at) values
  ('00000000-0000-4000-8000-0000000000a1', '${A}', 'Push', '2026-12-02 18:00Z', '2026-12-02 19:00Z'),
  ('00000000-0000-4000-8000-0000000000b1', '${B}', 'Push', '2026-12-03 18:00Z', '2026-12-03 19:00Z');
insert into set_entries (id, session_id, exercise_id, exercise_position, set_number, weight_kg, reps, done) values
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000000a1', '${BENCH}', 0, 1, 100, 5, true),
  (gen_random_uuid(), '00000000-0000-4000-8000-0000000000b1', '${BENCH}', 0, 1, 80, 8, true);
`;

let db: PGlite;

/** Runs a query as a signed-in user (or anon), the way PostgREST does, then back to admin. */
async function as<T>(user: string | 'anon', sql: string, params: unknown[] = []) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${user === 'anon' ? '' : user}', false);
                 set role ${user === 'anon' ? 'anon' : 'authenticated'};`);
  try {
    return await db.query<T>(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE);
  await db.exec(fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8'));
  await db.exec(DATA);
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe.each([
  ['bodyweight_logs', 'weight_kg'],
  ['body_measurements', 'chest_cm'],
  ['profile_private', 'height_cm'],
])('%s', (table, column) => {
  it('the owner reads their own rows', async () => {
    const own = await as(A, `select ${column} from ${table} where user_id = $1`, [A]);
    expect(own.rows.length).toBeGreaterThan(0);
  });

  it('a friend reads nothing of it', async () => {
    const r = await as(B, `select ${column} from ${table} where user_id = $1`, [A]);
    expect(r.rows).toEqual([]);
  });

  it('a signed-out visitor reads nothing at all', async () => {
    const r = await as('anon', `select * from ${table}`);
    expect(r.rows).toEqual([]);
  });

  it('a friend cannot change or delete it', async () => {
    const upd = await as(B, `update ${table} set ${column} = 1 where user_id = $1`, [A]);
    const del = await as(B, `delete from ${table} where user_id = $1`, [A]);
    expect(upd.affectedRows ?? 0).toBe(0);
    expect(del.affectedRows ?? 0).toBe(0);
    const still = await db.query<Record<string, number>>(
      `select ${column} from ${table} where user_id = $1 and ${column} = 1`,
      [A],
    );
    expect(still.rows).toEqual([]);
  });
});

it('a friend cannot log a bodyweight in your name', async () => {
  await expect(
    as(
      B,
      `insert into bodyweight_logs (id, user_id, logged_on, weight_kg)
       values (gen_random_uuid(), $1, '2026-12-05', 50)`,
      [A],
    ),
  ).rejects.toThrow(/row-level security/);
});

it('profiles, which everyone reads, hold no body data', async () => {
  const cols = await db.query<{ column_name: string }>(
    `select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'profiles'`,
  );
  const names = cols.rows.map((c) => c.column_name);
  expect(names).toContain('sex');
  expect(names.filter((n) => /weight|height|_cm$|bmi|body/.test(n))).toEqual([]);
});

describe('the DOTS leaderboard', () => {
  type Row = { user_id: string; value: string | number | null; rank: number };
  const board = (user: string, metric: string) =>
    as<Row>(user, `select * from get_leaderboard('friends', $1, 'all')`, [metric]);

  it('ranks a friend but never returns their score', async () => {
    const rows = (await board(B, `dots:${BENCH}`)).rows;
    expect(rows.map((r) => r.user_id).sort()).toEqual([A, B]);
    expect(rows.find((r) => r.user_id === A)?.value).toBeNull();
  });

  it('shows you your own score, the same DOTS the app computes', async () => {
    const mine = (await board(B, `dots:${BENCH}`)).rows.find((r) => r.user_id === B);
    // B: 80 kg × 8 at 90 kg bodyweight (their latest log).
    const expected = Math.round(dots(e1rm(80, 8), 90, 'male')! * 10) / 10;
    expect(Number(mine?.value)).toBeCloseTo(expected, 1);
  });

  it('uses the latest bodyweight, and a friend still only sees a rank', async () => {
    const mine = (await board(A, `dots:${BENCH}`)).rows.find((r) => r.user_id === A);
    expect(Number(mine?.value)).toBeCloseTo(Math.round(dots(e1rm(100, 5), 80, 'male')! * 10) / 10, 1);
    const rows = (await board(B, `dots:${BENCH}`)).rows;
    expect(Number(rows.find((r) => r.user_id === A)?.rank)).toBe(1);
  });

  it('returns only rank, name, avatar and the score', async () => {
    const r = await board(B, `dots:${BENCH}`);
    expect(r.fields.map((f) => f.name)).toEqual([
      'rank',
      'user_id',
      'username',
      'display_name',
      'avatar_url',
      'value',
    ]);
  });

  it('the kg board shows lifts, not bodyweight', async () => {
    const rows = (await board(B, BENCH)).rows;
    expect(Number(rows.find((r) => r.user_id === A)?.value)).toBeCloseTo(e1rm(100, 5), 1);
  });
});
