/** Rows per request: PostgREST returns at most its "Max rows" setting (1000 by default) per response. */
export const READ_PAGE = 1000;

type Page<T, E> = PromiseLike<{ data: T[] | null; error: E | null }>;

/**
 * Reads every row of a query in pages, so a `.limit(5000)` cannot be cut short by the server's row
 * cap without anyone noticing (review 2026-12-04 L-2). `page` must return a stably ordered query
 * for the given inclusive range. Stops at `cap` rows; `truncated` says whether rows were left.
 */
export async function readAll<T, E = unknown>(
  page: (from: number, to: number) => Page<T, E>,
  cap = 20_000,
): Promise<{ data: T[]; error: E | null; truncated: boolean }> {
  const rows: T[] = [];
  for (let from = 0; from < cap; from += READ_PAGE) {
    const { data, error } = await page(from, Math.min(from + READ_PAGE, cap) - 1);
    if (error) return { data: rows, error, truncated: false };
    rows.push(...(data ?? []));
    if (!data || data.length < READ_PAGE) return { data: rows, error: null, truncated: false };
  }
  return { data: rows, error: null, truncated: true };
}
