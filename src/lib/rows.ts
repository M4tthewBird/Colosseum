/**
 * Reading from Supabase without losing rows, and putting what people type into its filters.
 * Pure apart from the query handed in — covered by rows.test.ts.
 */

type Answer<T> = { data: T[] | null; error: { message: string } | null };
/** The part of a supabase-js query this needs (its own types are far more general). */
export interface RowQuery<T> {
  gt: (column: string, value: string) => RowQuery<T>;
  order: (column: string) => { limit: (count: number) => PromiseLike<Answer<T>> };
}

/** One answer holds at most this many rows, whatever is asked for (Supabase's default). */
export const PAGE = 1000;

/**
 * Every row of a query. A longer list than one answer holds comes in pages; each starts after the
 * last key of the one before, so a row written meanwhile cannot shift a page and hide others.
 * `make` builds the query anew for each page, as `supabase.from(…).select(…).eq(…) as never`.
 */
export async function everyRow<T>(make: () => RowQuery<T>, key = 'id'): Promise<T[]> {
  const out: T[] = [];
  let last: string | null = null;
  for (;;) {
    const query: RowQuery<T> = last === null ? make() : make().gt(key, last);
    const answer: Answer<T> = await query.order(key).limit(PAGE);
    if (answer.error) throw new Error(answer.error.message);
    const rows = answer.data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
    last = String((rows[rows.length - 1] as Record<string, unknown>)[key]);
  }
}

/** Splits a list, for `.in()` filters: the ids travel in the address of the request. */
export function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** What someone typed as part of a LIKE pattern: %, _ and \ stand for themselves. */
export function likeText(typed: string): string {
  return typed.replace(/[\\%_]/g, '\\$&');
}

/** A value inside .or(): quoted, so a comma, dot or bracket in it does not end the filter. */
export function orValue(value: string): string {
  return `"${value.replace(/[\\"]/g, '\\$&')}"`;
}
