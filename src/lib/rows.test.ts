import { chunks, everyRow, likeText, orValue, PAGE, type RowQuery } from './rows';

type Row = { id: string };

/** A table that answers like PostgREST: sorted, after a key, and never more than PAGE rows. */
function table(rows: Row[], onPage: (n: number) => void = () => {}) {
  let pages = 0;
  return (): RowQuery<Row> => {
    let after = '';
    const q: RowQuery<Row> = {
      gt: (_c, v) => {
        after = v;
        return q;
      },
      order: () => ({
        limit: async (n) => {
          const data = [...rows]
            .sort((a, b) => a.id.localeCompare(b.id))
            .filter((r) => r.id > after)
            .slice(0, Math.min(n, PAGE));
          onPage(pages++);
          return { data, error: null };
        },
      }),
    };
    return q;
  };
}
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(6, '0') }));

describe('everyRow', () => {
  it.each([0, 1, PAGE - 1, PAGE, PAGE + 1, 2 * PAGE + 345])('reads all of %i rows', async (n) => {
    const out = await everyRow(table(many(n)));
    expect(out).toHaveLength(n);
    expect(new Set(out.map((r) => r.id)).size).toBe(n);
  });

  it('a row added while reading neither hides nor doubles another', async () => {
    const rows = many(PAGE + 500);
    const out = await everyRow(table(rows, (page) => page === 0 && rows.push({ id: '000000a' })));
    expect(new Set(out.map((r) => r.id)).size).toBe(out.length);
    expect(many(PAGE + 500).every((r) => out.some((o) => o.id === r.id))).toBe(true);
  });

  it('passes an error on', async () => {
    const q = { order: () => ({ limit: async () => ({ data: null, error: { message: 'no' } }) }) };
    await expect(everyRow(() => q as never)).rejects.toThrow('no');
  });
});

it('chunks keeps every item', () => {
  expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  expect(chunks([], 2)).toEqual([]);
});

describe('typed text in filters', () => {
  it('likeText makes wildcards plain', () => {
    expect(likeText('a_b')).toBe('a\\_b');
    expect(likeText('100%')).toBe('100\\%');
    expect(likeText('back\\slash')).toBe('back\\\\slash');
    expect(likeText('Form Factory')).toBe('Form Factory');
  });
  it('orValue keeps commas, brackets and quotes inside the value', () => {
    expect(orValue('%Gym, Praha (Karlín)%')).toBe('"%Gym, Praha (Karlín)%"');
    expect(orValue('a"b\\c')).toBe('"a\\"b\\\\c"');
  });
});
