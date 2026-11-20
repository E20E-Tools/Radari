/** Structured JSON-line logger for server code. Secrets, tokens and emails are masked. */
type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const SECRET_KEY = /pass(word)?|secret|token|authorization|api[_-]?key|cookie|session|credential/i;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const BEARER = /\b(Bearer\s+)?(rk_|sb_secret_|sb_publishable_|sk-|gsk_)[\w-]{8,}/g;
// Generic "Bearer <anything>" and JWT-shaped strings (three base64url segments starting eyJ).
const GENERIC_BEARER = /\bBearer\s+[\w.~+/=-]{8,}/gi;
const JWT = /\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}/g;
const MAX_DEPTH = 4;

function redactString(value: string) {
  return value
    .replace(GENERIC_BEARER, "[redacted]")
    .replace(JWT, "[redacted]")
    .replace(BEARER, "[redacted]")
    .replace(EMAIL, "[email]")
    .slice(0, 2000);
}

/**
 * Fail-closed redaction: objects nested deeper than MAX_DEPTH, circular references and
 * unknown object kinds are replaced by opaque markers, never returned unredacted.
 */
export function redact(value: unknown, key = "", depth = 0, seen = new WeakSet<object>()): unknown {
  if (SECRET_KEY.test(key)) return "[redacted]";
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") {
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "function" || typeof value === "symbol") return `[${typeof value}]`;
    return value;
  }
  if (depth > MAX_DEPTH) return "[truncated]";
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (value instanceof Error) {
    const out: Fields = { name: value.name, message: redactString(String(value.message)) };
    if (value.cause !== undefined) out["cause"] = redact(value.cause, "", depth + 1, seen);
    return out;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, "", depth + 1, seen));
  return Object.fromEntries(
    Object.entries(value as Fields)
      .slice(0, 100)
      .map(([k, v]) => [k, redact(v, k, depth + 1, seen)]),
  );
}

export function formatLog(level: Level, event: string, fields: Fields = {}, now = new Date()) {
  return JSON.stringify({ ts: now.toISOString(), level, event, ...(redact(fields) as Fields) });
}

function write(level: Level, event: string, fields?: Fields) {
  const line = formatLog(level, event, fields);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (event: string, fields?: Fields) => write("debug", event, fields),
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  error: (event: string, fields?: Fields) => write("error", event, fields),
};

/** Request id from the hosting edge when present, else a fresh one. */
export const requestId = (headers: Headers) =>
  headers.get("cf-ray") ?? headers.get("x-request-id") ?? crypto.randomUUID();
