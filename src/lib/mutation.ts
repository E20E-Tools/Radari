/** Shared save-result handling: classify failures, time out slow saves, retry only safe operations. */

export type FailureKind =
  "offline" | "timeout" | "unauthorized" | "forbidden" | "conflict" | "constraint" | "unknown";

export interface SaveFailure {
  kind: FailureKind;
  message: string;
}
export type SaveResult<T = void> = { ok: true; value: T } | { ok: false; failure: SaveFailure };

const TEXT: Record<FailureKind, string> = {
  offline: "You're offline — nothing was saved.",
  timeout: "The server didn't answer in time — nothing was confirmed.",
  unauthorized: "Your session expired — sign in again.",
  forbidden: "You don't have permission for this change.",
  conflict: "Someone else changed this first.",
  constraint: "The server refused the data.",
  unknown: "Save failed.",
};

export function classifyError(
  err: unknown,
  online = typeof navigator === "undefined" ? true : navigator.onLine,
): SaveFailure {
  const e = (err ?? {}) as { message?: string; code?: string; status?: number; name?: string };
  const msg = String(e.message ?? err ?? "");
  let kind: FailureKind = "unknown";
  if (!online || /failed to fetch|networkerror|load failed/i.test(msg)) kind = "offline";
  else if (e.name === "TimeoutError" || /timed out|timeout/i.test(msg)) kind = "timeout";
  else if (e.status === 401 || e.code === "PGRST301" || /jwt|not authenticated/i.test(msg))
    kind = "unauthorized";
  else if (
    e.status === 403 ||
    e.code === "42501" ||
    /not_authorized|permission denied|row-level security/i.test(msg)
  )
    kind = "forbidden";
  else if (/stale_revision|conflict/i.test(msg)) kind = "conflict";
  else if (
    /^(23|22|P0)/.test(e.code ?? "") ||
    /invalid_|reason_required|already_exists|not_found|duplicate|violates/i.test(msg)
  )
    kind = "constraint";
  const detail = kind === "constraint" || kind === "unknown" ? ` (${msg.slice(0, 160)})` : "";
  return { kind, message: TEXT[kind] + detail };
}

export class TimeoutError extends Error {
  override name = "TimeoutError";
}

export function withTimeout<T>(p: PromiseLike<T>, ms = 15000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new TimeoutError("Request timed out")), ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Retries only when the operation is idempotent and the failure is transient. */
export async function runSave<T>(
  fn: () => PromiseLike<{ data: T; error: unknown }>,
  opts: { idempotent: boolean; retries?: number; timeoutMs?: number; online?: () => boolean } = {
    idempotent: false,
  },
): Promise<SaveResult<T>> {
  const attempts = opts.idempotent ? (opts.retries ?? 2) + 1 : 1;
  let last: SaveFailure = { kind: "unknown", message: TEXT.unknown };
  for (let i = 0; i < attempts; i++) {
    const online = opts.online
      ? opts.online()
      : typeof navigator === "undefined" || navigator.onLine;
    if (!online) return { ok: false, failure: classifyError(null, false) };
    try {
      const { data, error } = await withTimeout(fn(), opts.timeoutMs ?? 15000);
      if (!error) return { ok: true, value: data };
      last = classifyError(error, online);
    } catch (e) {
      last = classifyError(e, online);
    }
    if (last.kind !== "timeout" && last.kind !== "offline") break;
  }
  return { ok: false, failure: last };
}

/** Prevents a second submit for the same key while one is in flight. */
export function createInflight() {
  const busy = new Set<string>();
  return {
    has: (k: string) => busy.has(k),
    async run<T>(k: string, fn: () => Promise<T>, onBusy: T): Promise<T> {
      if (busy.has(k)) return onBusy;
      busy.add(k);
      try {
        return await fn();
      } finally {
        busy.delete(k);
      }
    },
  };
}
