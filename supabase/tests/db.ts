/**
 * The real supabase/schema.sql in PGlite (Postgres in WebAssembly), with stand-ins for what
 * Supabase provides: auth.uid(), the anon and authenticated roles, storage.
 */
import fs from 'node:fs';
import path from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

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

const read = (...file: string[]) => fs.readFileSync(path.join(__dirname, '..', ...file), 'utf8');

export interface TestDb {
  db: PGlite;
  /** Runs a query as a signed-in user (or anon), the way PostgREST does, then back to admin. */
  as: <T>(
    user: string | 'anon',
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: T[]; affectedRows?: number; fields: { name: string }[] }>;
}

export async function openDb(data: string): Promise<TestDb> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE);
  await db.exec(read('schema.sql'));
  await db.exec(data);
  return {
    db,
    as: async <T>(user: string | 'anon', sql: string, params: unknown[] = []) => {
      const anon = user === 'anon';
      await db.exec(`select set_config('request.jwt.claim.sub', '${anon ? '' : user}', false);
                     set role ${anon ? 'anon' : 'authenticated'};`);
      try {
        return await db.query<T>(sql, params);
      } finally {
        await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
      }
    },
  };
}

/** An update as it is run in the SQL editor. */
export const update = (name: string) => read('updates', name);
