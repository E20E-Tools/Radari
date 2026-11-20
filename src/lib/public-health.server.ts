import { deadline, raceAbort } from "./http-guard";
import { publicClient } from "./public-api.server";

export const PUBLIC_HEALTH_TIMEOUT_MS = 2_000;
export const PUBLIC_HEALTH_CACHE_MS = 15_000;

/** Per-worker cache and concurrent coalescing bound database traffic, including failed checks. */
export function createPublicHealth(
  probe: (signal: AbortSignal) => Promise<boolean>,
  now = Date.now,
  timeoutMs = PUBLIC_HEALTH_TIMEOUT_MS,
) {
  let cached: { ok: boolean; expires: number } | undefined;
  let pending: Promise<boolean> | undefined;
  const check = async () => {
    const d = deadline(timeoutMs);
    try {
      return await raceAbort(
        Promise.resolve().then(() => probe(d.signal)),
        d.signal,
      );
    } catch {
      return false;
    } finally {
      d.clear();
    }
  };
  return async (): Promise<Response> => {
    let ok: boolean;
    if (cached && cached.expires > now()) ok = cached.ok;
    else {
      pending ??= check().then((result) => {
        cached = { ok: result, expires: now() + PUBLIC_HEALTH_CACHE_MS };
        pending = undefined;
        return result;
      });
      ok = await pending;
    }
    return Response.json(
      { status: ok ? "ok" : "degraded" },
      {
        status: ok ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  };
}

export const publicHealth = createPublicHealth(async (signal) => {
  // Public, projected data only; zero rows is still a successful database check.
  const { error } = await publicClient()
    .from("radar_items_public")
    .select("id")
    .limit(1)
    .abortSignal(signal);
  return !error;
});
