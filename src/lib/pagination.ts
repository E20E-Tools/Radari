/** Shared pagination limits and opaque cursors (encoded offsets) for list endpoints. */
import { PAGE_LIMITS } from "./limits";
export const MAX_PAGE_SIZE = PAGE_LIMITS.maxPageSize;
export const MAX_KEYED_PAGE_SIZE = PAGE_LIMITS.maxKeyedPageSize;
export const MAX_LIST_ROWS = PAGE_LIMITS.maxListRows;

export function encodeCursor(offset: number): string {
  return btoa(`o:${offset}`).replace(/=+$/, "");
}

export function decodeCursor(cursor: string | undefined): number | null {
  if (!cursor || cursor.length > 40) return null;
  try {
    const m = /^o:(\d{1,15})$/.exec(atob(cursor));
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

/** Next cursor or null when the last page was reached. */
export function nextCursor(offset: number, size: number, total: number): string | null {
  return offset + size < total ? encodeCursor(offset + size) : null;
}
