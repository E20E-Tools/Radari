/**
 * New-version detection (pure logic, no React). The page's own build ID is compared with the
 * one served at /version.json. Checks run on focus/visibility, at most every 10 minutes while
 * visible, and after a server-function failure that looks like a stale build. Network or parse
 * failures are silent: the notice only appears when a different, valid ID is read.
 */
export const VERSION_URL = "/version.json";
export const VISIBLE_INTERVAL_MS = 10 * 60 * 1000;
/** Shortest gap between two checks of any kind, so bursts of focus/errors cost one request. */
export const MIN_GAP_MS = 30 * 1000;

const ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export function parseVersionPayload(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const id = (body as { buildId?: unknown }).buildId;
  return typeof id === "string" && ID_PATTERN.test(id) ? id : null;
}

/** True when a failed server-function call suggests the page is older than the server. */
export function isStaleBuildError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { status?: unknown; statusCode?: unknown; message?: unknown };
  if (e.status === 404 || e.statusCode === 404) return true;
  const msg = typeof e.message === "string" ? e.message : "";
  return /\b404\b|server ?fn.*not found|function.*not found|unknown (server )?function/i.test(msg);
}

export type VersionChecker = {
  /** Runs a check unless one ran within MIN_GAP_MS (or `force` bypasses the gap). */
  check: (opts?: { force?: boolean }) => Promise<void>;
  /** Interval tick: checks only when the last check is at least VISIBLE_INTERVAL_MS old. */
  tick: () => Promise<void>;
};

export function createVersionChecker(deps: {
  currentId: string;
  fetchId: () => Promise<string | null>;
  onNewVersion: (id: string) => void;
  now?: () => number;
  isOnline?: () => boolean;
}): VersionChecker {
  const now = deps.now ?? (() => Date.now());
  const online = deps.isOnline ?? (() => true);
  let last = -Infinity;
  let inFlight: Promise<void> | null = null;
  let announced = false;

  const run = async () => {
    last = now();
    let id: string | null = null;
    try {
      id = await deps.fetchId();
    } catch {
      id = null;
    }
    if (id && id !== deps.currentId && !announced) {
      announced = true;
      deps.onNewVersion(id);
    }
  };

  const check: VersionChecker["check"] = async (opts) => {
    if (announced || !online()) return;
    if (inFlight) return inFlight;
    if (!opts?.force && now() - last < MIN_GAP_MS) return;
    inFlight = run().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  return {
    check,
    tick: async () => {
      if (now() - last >= VISIBLE_INTERVAL_MS) await check();
    },
  };
}

/** A hung request must not block later checks. */
export const FETCH_TIMEOUT_MS = 5000;

/** Fetches the served build ID; any failure or timeout resolves to null (no console noise). */
export async function fetchServedBuildId(fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(VERSION_URL, {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return parseVersionPayload(await res.json());
  } catch {
    return null;
  }
}

/* Cross-module signal: server-function middleware asks the mounted notice to re-check. */
type Listener = (definite: boolean) => void;
const listeners = new Set<Listener>();
export function onStaleBuildSuspected(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
/** `definite`: a clear stale-build signal (bypasses the 30-second gap); otherwise throttled. */
export function reportStaleBuildSuspected(definite = true): void {
  for (const fn of listeners) fn(definite);
}
