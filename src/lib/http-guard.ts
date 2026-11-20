/**
 * Shared guards for outbound HTTP: deadlines that also bound work ignoring AbortSignal,
 * byte-capped body reads, and an SSE reader with hard limits that always cancels its reader.
 */

export class DeadlineError extends Error {
  constructor(message = "timeout") {
    super(message);
    this.name = "TimeoutError";
  }
}

/** Caller-initiated cancellation; deliberately not classified as a timeout. */
export class CancelledError extends Error {
  constructor() {
    super("cancelled");
    this.name = "CancelledError";
  }
}

export type StreamLimitCode = "too_many_bytes" | "event_too_large" | "buffer_too_large";
export class StreamLimitError extends Error {
  constructor(public code: StreamLimitCode) {
    super(`stream limit: ${code}`);
    this.name = "StreamLimitError";
  }
}

/** Hard ceilings for provider SSE streams (bytes on the wire, one event, pending buffer). */
export const SSE_LIMITS = {
  maxBytes: 4_000_000,
  maxEventChars: 256_000,
  maxBufferChars: 512_000,
} as const;

/** Default deadlines (ms) for non-AI outbound calls. */
export const OUTBOUND_TIMEOUTS = {
  email: 15_000,
  webhook: 10_000,
  integrationTest: 8_000,
  adr: 10_000,
  dohQuery: 3_000,
} as const;

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DeadlineError("aborted");
}

/** Rejects as soon as `signal` aborts, even if `p` never settles (e.g. a resolver ignoring signals). */
export function raceAbort<T>(p: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) {
    p.catch(() => undefined);
    return Promise.reject(abortReason(signal));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortReason(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

/** Combines an optional parent signal with a fresh timeout; `clear` must run in a finally block. */
export function deadline(ms: number, parent?: AbortSignal | null) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new DeadlineError()), ms);
  const onParent = () => ctl.abort(parent ? abortReason(parent) : undefined);
  if (parent) {
    if (parent.aborted) onParent();
    else parent.addEventListener("abort", onParent, { once: true });
  }
  return {
    signal: ctl.signal,
    abort: (reason?: unknown) => ctl.abort(reason ?? new CancelledError()),
    clear: () => {
      clearTimeout(timer);
      parent?.removeEventListener("abort", onParent);
    },
  };
}

/** fetch with an end-to-end deadline covering headers; pair with readCappedText for the body. */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  ms: number,
  doFetch: typeof fetch = fetch,
): Promise<Response> {
  const d = deadline(ms, init.signal);
  try {
    const res = await raceAbort(doFetch(url, { ...init, signal: d.signal }), d.signal);
    // Callers here only need the status: release the body so the connection is freed.
    void res.body?.cancel().catch(() => undefined);
    return res;
  } finally {
    d.clear();
  }
}

/** Reads at most `max` bytes; returns null (reader cancelled) when larger. Honours `signal`. */
export async function readCappedText(
  res: Response,
  max: number,
  signal?: AbortSignal | null,
): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await raceAbort(reader.read(), signal);
      if (done) {
        finished = true;
        break;
      }
      size += value.byteLength;
      if (size > max) return null;
      chunks.push(value);
    }
  } finally {
    if (!finished) void reader.cancel().catch(() => undefined);
  }
  const all = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

/**
 * Yields SSE `data:` payloads (trimmed, excluding `[DONE]`). Throws StreamLimitError past the
 * byte/event/buffer caps. The reader is cancelled whenever iteration stops early — a consumer
 * `break`, a thrown limit, or an aborted signal — so no stream is left open.
 */
export async function* sseData(
  body: ReadableStream<Uint8Array>,
  opts: {
    signal?: AbortSignal | null | undefined;
    limits?: Partial<Record<keyof typeof SSE_LIMITS, number>>;
  } = {},
): AsyncGenerator<string> {
  const lim = { ...SSE_LIMITS, ...opts.limits };
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let bytes = 0;
  let finished = false;
  try {
    for (;;) {
      const { value, done } = await raceAbort(reader.read(), opts.signal);
      if (done) {
        finished = true;
        buf += dec.decode();
      } else {
        bytes += value.byteLength;
        if (bytes > lim.maxBytes) throw new StreamLimitError("too_many_bytes");
        buf += dec.decode(value, { stream: true });
      }
      const lines = buf.split("\n");
      buf = done ? "" : (lines.pop() ?? "");
      if (buf.length > lim.maxEventChars) throw new StreamLimitError("event_too_large");
      if (buf.length > lim.maxBufferChars) throw new StreamLimitError("buffer_too_large");
      for (const line of lines) {
        if (line.length > lim.maxEventChars) throw new StreamLimitError("event_too_large");
        if (!line.startsWith("data:")) continue;
        const p = line.slice(5).trim();
        if (!p || p === "[DONE]") continue;
        yield p;
      }
      if (done) return;
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined);
  }
}

type Schema = Record<string, unknown>;

/**
 * Validates parsed JSON against the subset of JSON Schema used for strict AI outputs
 * (type, enum, properties, required, additionalProperties:false, items, min/maxItems, maxLength).
 * Returns the first problem path, or null when valid. An empty schema accepts anything.
 */
export function validateJson(value: unknown, schema: Schema, path = "$"): string | null {
  const types = schema["type"];
  const t = Array.isArray(types) ? types : types ? [types] : [];
  if (t.length) {
    const ok = t.some((ty) => {
      if (ty === "null") return value === null;
      if (ty === "array") return Array.isArray(value);
      if (ty === "object")
        return typeof value === "object" && value !== null && !Array.isArray(value);
      if (ty === "integer") return Number.isInteger(value);
      if (ty === "number") return typeof value === "number" && Number.isFinite(value);
      return typeof value === ty;
    });
    if (!ok) return `${path}: expected ${t.join("|")}`;
  }
  const en = schema["enum"];
  if (Array.isArray(en) && !en.includes(value as never)) return `${path}: not in enum`;
  if (typeof value === "string" && typeof schema["maxLength"] === "number")
    if (value.length > schema["maxLength"]) return `${path}: too long`;
  if (Array.isArray(value)) {
    if (typeof schema["maxItems"] === "number" && value.length > schema["maxItems"])
      return `${path}: too many items`;
    if (typeof schema["minItems"] === "number" && value.length < schema["minItems"])
      return `${path}: too few items`;
    const items = schema["items"];
    if (items && typeof items === "object")
      for (let i = 0; i < value.length; i++) {
        const e = validateJson(value[i], items as Schema, `${path}[${i}]`);
        if (e) return e;
      }
  }
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const props = (schema["properties"] ?? {}) as Record<string, Schema>;
    for (const k of (schema["required"] as string[] | undefined) ?? [])
      if (!(k in obj)) return `${path}.${k}: missing`;
    for (const [k, v] of Object.entries(obj)) {
      if (props[k]) {
        const e = validateJson(v, props[k], `${path}.${k}`);
        if (e) return e;
      } else if (schema["additionalProperties"] === false) return `${path}.${k}: not allowed`;
    }
  }
  return null;
}
