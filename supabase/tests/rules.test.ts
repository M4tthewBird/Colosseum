/**
 * What the database allows, as people would try it: friendships, likes and comments, gyms, hours
 * and wars. The holes closed by updates/2026-12-23-rules.sql.
 */
import { openDb, update, type TestDb } from './db';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Anna trains; Mia is a stranger with a second account. */
const [ANNA, BARA, MIA, MIA2] = [1, 2, 3, 4].map(id);
const BENCH = id(100);
const GYM = id(300);
const WORKOUT = id(200);

const DATA = `
insert into auth.users (id) values ('${ANNA}'), ('${BARA}'), ('${MIA}'), ('${MIA2}');
insert into profiles (id, username, display_name, sex) values
  ('${ANNA}', 'anna', 'Anna', 'female'), ('${BARA}', 'bara', 'Bara', 'female'),
  ('${MIA}', 'mia', 'Mia', 'female'), ('${MIA2}', 'mia2', 'Mia', 'female');
insert into exercises (id, name) values ('${BENCH}', 'Bench Press');
insert into workout_sessions (id, user_id, name, started_at, finished_at, set_count) values
  ('${WORKOUT}', '${ANNA}', 'Push', now() - interval '2 hours', now() - interval '1 hour', 3);
insert into gyms (id, name, city, created_by, lat, lng) values
  ('${GYM}', 'Iron', 'Brno', '${MIA}', 49.2, 16.6);
`;

let db: TestDb['db'];
let as: TestDb['as'];

beforeEach(async () => {
  ({ db, as } = await openDb(DATA));
}, 120_000);
afterEach(async () => {
  await db?.close();
});

const count = async (table: string, where = 'true') =>
  (await db.query<{ n: number }>(`select count(*)::int n from ${table} where ${where}`)).rows[0].n;

it('the update runs again without a problem', async () => {
  await db.exec(update('2026-12-23-rules.sql'));
  await db.exec(update('2026-12-23-rules.sql'));
}, 60_000);

describe('friends', () => {
  const ask = (from: string, to: string) =>
    as(from, `insert into friendships (requester_id, addressee_id) values ('${from}', '${to}')`);

  it('the person asked accepts', async () => {
    await ask(BARA, ANNA);
    await as(
      ANNA,
      `update friendships set status = 'accepted' where requester_id = '${BARA}' and addressee_id = '${ANNA}'`,
    );
    expect((await as(BARA, 'select id from workout_sessions')).rows).toHaveLength(1);
  });

  it('nobody becomes a friend of someone who never agreed', async () => {
    await ask(MIA2, MIA);
    // Mia turns a request from her own second account into one from Anna.
    await expect(
      as(
        MIA,
        `update friendships set requester_id = '${ANNA}', status = 'accepted' where addressee_id = '${MIA}'`,
      ),
    ).rejects.toThrow(/permission denied/);
    expect((await as(MIA, 'select id from workout_sessions')).rows).toEqual([]);
  });

  it('a request cannot be sent as accepted, or in someone else’s name', async () => {
    await expect(
      as(
        MIA,
        `insert into friendships (requester_id, addressee_id, status) values ('${MIA}', '${ANNA}', 'accepted')`,
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      as(MIA, `insert into friendships (requester_id, addressee_id) values ('${ANNA}', '${MIA}')`),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('likes and comments on a workout', () => {
  const like = (who: string) =>
    as(who, `insert into session_likes (session_id, user_id) values ('${WORKOUT}', '${who}')`);
  const comment = (who: string) =>
    as(
      who,
      `insert into session_comments (session_id, user_id, body) values ('${WORKOUT}', '${who}', 'Nice')`,
    );

  it('a friend may', async () => {
    await db.exec(
      `insert into friendships (requester_id, addressee_id, status) values ('${ANNA}', '${BARA}', 'accepted')`,
    );
    await like(BARA);
    await comment(BARA);
    expect(await count('session_likes')).toBe(1);
    expect(await count('session_comments')).toBe(1);
  });

  it('a stranger may not', async () => {
    await expect(like(MIA)).rejects.toThrow(/row-level security/);
    await expect(comment(MIA)).rejects.toThrow(/row-level security/);
  });
});

it('a set of 0 reps is not a best', async () => {
  await db.exec(`insert into set_entries (id, session_id, exercise_id, exercise_position, set_number, weight_kg, reps, done) values
    (gen_random_uuid(), '${WORKOUT}', '${BENCH}', 0, 1, 60, 5, true),
    (gen_random_uuid(), '${WORKOUT}', '${BENCH}', 0, 2, 200, 0, true)`);
  const board = await as<{ value: string }>(
    ANNA,
    `select value from get_leaderboard('friends', '${BENCH}', 'all')`,
  );
  expect(Number(board.rows[0].value)).toBe(70);
  const best = await as<{ best_weight_kg: string }>(ANNA, 'select * from exercise_bests');
  expect(Number(best.rows[0].best_weight_kg)).toBe(60);
});

describe('gym visits', () => {
  /** A visit from `from` to `to` hours ago, with both scans right. */
  const visit = async (who: string, from: number, to: number) => {
    const sig = (await db.query<{ s: string }>(`select gym_signature('${GYM}') s`)).rows[0].s;
    await as(
      who,
      `insert into gym_visits (id, user_id, gym_id, in_code, in_at, in_lat, in_lng, out_code, out_at, out_lat, out_lng)
       values (gen_random_uuid(), '${who}', '${GYM}', '${sig}', now() - interval '${from} hours', 49.2, 16.6,
               '${sig}', now() - interval '${to} hours', 49.2, 16.6)`,
    );
  };
  const minutes = async (who: string) =>
    (await db.query<{ minutes: number }>(`select minutes from homes where user_id = '${who}'`))
      .rows[0]?.minutes ?? 0;

  it('two visits a day both pay in', async () => {
    await visit(ANNA, 10, 9);
    await visit(ANNA, 4, 2);
    expect(await minutes(ANNA)).toBe(180);
  });

  it('the same hours pay in once', async () => {
    for (let i = 0; i < 5; i++) await visit(ANNA, 4, 2);
    await visit(ANNA, 3, 1);
    expect(await minutes(ANNA)).toBe(120);
    // Someone else at the gym at that time is not affected.
    await visit(BARA, 4, 2);
    expect(await minutes(BARA)).toBe(120);
  });

  it('whoever added a gym cannot delete it once others use it', async () => {
    await visit(ANNA, 4, 2);
    await as(MIA, `delete from gyms where id = '${GYM}'`);
    expect(await count('gyms')).toBe(1);
    expect(await count('gym_visits')).toBe(1);
  });

  it('but can take back one nobody uses, and nothing of it stays', async () => {
    await db.exec(`update profiles set home_gym_id = '${GYM}' where id = '${MIA}'`);
    await visit(MIA, 4, 2);
    expect(await count('treasuries', `owner_id = '${GYM}'`)).toBe(1);
    await as(MIA, `delete from gyms where id = '${GYM}'`);
    expect(await count('gyms')).toBe(0);
    expect(await count('treasuries', `owner_id = '${GYM}'`)).toBe(0);
  });
});

it('a deleted account leaves no house behind', async () => {
  await db.exec(`insert into homes (user_id, level, minutes) values ('${ANNA}', 2, 600)`);
  await as(ANNA, `select buy_ground_piece('home', '${ANNA}', 'palus', 2, 0)`);
  expect(await count('ground_pieces')).toBe(1);
  await as(ANNA, 'select delete_my_account()');
  expect(await count('profiles', `id = '${ANNA}'`)).toBe(0);
  expect(await count('ground_pieces')).toBe(0);
});

describe('ludus wars', () => {
  const [ROMA, GALLIA] = [401, 402].map(id);
  const run = (n: number, who: string, hoursAgo: number) =>
    db.exec(`insert into workout_sessions (id, user_id, name, kind, started_at, finished_at, distance_m, duration_s, run_place)
      values ('${id(n)}', '${who}', 'Run', 'run', now() - interval '${hoursAgo} hours',
              now() - interval '${hoursAgo} hours' + interval '30 minutes', 5000, 1800, 'outdoor')`);

  it('someone who joins halfway brings the workouts from then on', async () => {
    await db.exec(`
      insert into ludi (id, name, code) values ('${ROMA}', 'Roma', 'AAAAAA'), ('${GALLIA}', 'Gallia', 'BBBBBB');
      insert into ludus_members (user_id, ludus_id, joined_at) values
        ('${ANNA}', '${ROMA}', now() - interval '30 days'), ('${BARA}', '${GALLIA}', now() - interval '30 days'),
        ('${MIA}', '${ROMA}', now() - interval '20 hours');`);
    await run(501, ANNA, 40); // 10 + 5 for the day
    await run(502, MIA, 40); // before she joined
    await run(503, MIA, 10); // 10 + 5
    const points = await db.query<{ p: string }>(
      `select war_points('${ROMA}', now() - interval '60 hours', now()) p`,
    );
    expect(Number(points.rows[0].p)).toBe(30);
  });

  it('the laurels go to those who were in when it ended', async () => {
    await db.exec(`
      insert into ludi (id, name, code) values ('${ROMA}', 'Roma', 'AAAAAA'), ('${GALLIA}', 'Gallia', 'BBBBBB');
      insert into ludus_members (user_id, ludus_id, joined_at) values
        ('${ANNA}', '${ROMA}', now() - interval '30 days'), ('${BARA}', '${GALLIA}', now() - interval '30 days'),
        ('${MIA}', '${ROMA}', now() - interval '1 hour');
      insert into ludus_wars (id, attacker_id, defender_id, starts_at, ends_at, attacker_active, defender_active)
        values ('${id(600)}', '${ROMA}', '${GALLIA}', now() - interval '5 days', now() - interval '2 days', 2, 2);`);
    await run(504, ANNA, 80);
    await as(ANNA, `select settle_war('${id(600)}')`);
    const got = await db.query<{ user_id: string }>('select user_id from laurel_awards');
    expect(got.rows.map((r) => r.user_id)).toEqual([ANNA]);
  });
});

it('a city written another way is the same city on the map', async () => {
  await db.exec(`insert into gyms (id, name, city) values ('${id(301)}', 'Forge', ' brno')`);
  const map = await as<{ name: string }>(ANNA, `select name from city_map('Brno') order by name`);
  expect(map.rows.map((r) => r.name)).toEqual(['Forge', 'Iron']);
});
