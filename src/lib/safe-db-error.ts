import { log } from "./logger";
import { dbErrorText } from "./db-error-text";

/**
 * Turns a database error into text safe to show users. Short codes and
 * plain sentences raised by our own database functions pass through;
 * anything revealing tables, columns, constraints or SQL internals is
 * logged server-side and replaced with a generic message.
 */
export const GENERIC_DB_ERROR = "Something went wrong. Please try again.";
const CODE = /^[a-z][a-z0-9_]{2,60}$/;
const INTERNAL =
  /relation|column|constraint|violates|duplicate key|null value|syntax|schema|function\s|operator|permission denied|pgrst|jwt|\bsql|42\d{3}|23\d{3}|22\d{3}|public\.|_fkey|_pkey|_uq\b|invalid input|could not|does not exist/i;

/** Server entry registers the error-monitoring sink; unset in browsers and unit tests. */
let sink: ((message: string, context: string) => void) | undefined;
export function setDbErrorSink(fn: typeof sink) {
  sink = fn;
}

export function safeDbMessage(message: string | null | undefined, context = "db_error"): string {
  const m = (message ?? "").trim();
  if (m === "adopt_clearance_required") return dbErrorText(m);
  if (CODE.test(m)) return m;
  if (/permission denied|42501|not_authorized|not authorized/i.test(m)) return "not_authorized";
  if (m && m.length <= 160 && !INTERNAL.test(m)) return m;
  log.error(context, { message: m });
  try {
    sink?.(m, context);
  } catch {
    // monitoring never replaces the original error
  }
  return GENERIC_DB_ERROR;
}

export function dbError(message: string | null | undefined, context?: string): Error {
  return new Error(safeDbMessage(message, context));
}
