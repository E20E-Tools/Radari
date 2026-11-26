import { dohResolve, isPrivateAddress } from "@/lib/ai-endpoint";
import { deadline, raceAbort, readCappedText } from "@/lib/http-guard";
import {
  DEPS_SYSTEM,
  defaultVersion,
  matchProduct,
  parseOsvBatch,
  parseProduct,
  parseProductIndex,
  versionLicence,
  type Ecosystem,
  type EolProductIndex,
  type EolRelease,
} from "./lifecycle";

/**
 * Outbound lookups for lifecycle data. Exact HTTPS host allowlist (no user-supplied hosts), one
 * end-to-end deadline per call covering DoH, connect, headers and the capped body, redirects
 * refused, no credentials or cookies, JSON only. See docs/OUTBOUND-HTTP.md.
 */
export const LIFECYCLE_HOSTS = ["endoflife.date", "api.osv.dev", "api.deps.dev"] as const;
export const LIFECYCLE_TIMEOUT_MS = 10_000;
/** deps.dev package listings name every version (react ≈ 0.6 MB); others are far smaller. */
export const LIFECYCLE_MAX_BYTES = 3_000_000;

export type LookupError =
  | "not_allowed"
  | "not_public"
  | "redirect"
  | "not_found"
  | "too_large"
  | "bad_reply"
  | "timeout"
  | "network"
  | `http_${number}`;
export type Deps = {
  resolve?: typeof dohResolve;
  doFetch?: typeof fetch;
  timeoutMs?: number;
};

export function checkLifecycleUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  return (LIFECYCLE_HOSTS as readonly string[]).includes(u.hostname) ? u : null;
}

export async function fetchLifecycleJson(
  raw: string,
  init: { method?: "GET" | "POST"; body?: string },
  deps: Deps = {},
): Promise<{ ok: true; json: unknown } | { ok: false; error: LookupError }> {
  const url = checkLifecycleUrl(raw);
  if (!url) return { ok: false, error: "not_allowed" };
  const d = deadline(deps.timeoutMs ?? LIFECYCLE_TIMEOUT_MS);
  let res: Response | undefined;
  try {
    const ips = await raceAbort((deps.resolve ?? dohResolve)(url.hostname, d.signal), d.signal);
    if (!ips.length || ips.some(isPrivateAddress)) return { ok: false, error: "not_public" };
    res = await raceAbort(
      (deps.doFetch ?? fetch)(url.href, {
        method: init.method ?? "GET",
        ...(init.body ? { body: init.body } : {}),
        headers: {
          Accept: "application/json",
          "User-Agent": "TechRadar-Lifecycle/1.0",
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
        redirect: "manual",
        credentials: "omit",
        signal: d.signal,
      }),
      d.signal,
    );
    if (res.status >= 300 && res.status < 400) return { ok: false, error: "redirect" };
    if (res.status === 404) return { ok: false, error: "not_found" };
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    const text = await readCappedText(res, LIFECYCLE_MAX_BYTES, d.signal);
    if (text === null) return { ok: false, error: "too_large" };
    try {
      return { ok: true, json: JSON.parse(text) };
    } catch {
      return { ok: false, error: "bad_reply" };
    }
  } catch {
    return { ok: false, error: d.signal.aborted ? "timeout" : "network" };
  } finally {
    d.clear();
    d.abort();
    const body = res?.body;
    if (body && !body.locked) void body.cancel().catch(() => undefined);
  }
}

/** Resolves each host once per run (the job makes several calls to the same three hosts). */
export function cachedResolver(resolve: typeof dohResolve = dohResolve): typeof dohResolve {
  const memo = new Map<string, Promise<string[]>>();
  return (host, signal) => {
    let p = memo.get(host);
    if (!p) {
      p = resolve(host, signal);
      memo.set(host, p);
      p.catch(() => memo.delete(host));
    }
    return p;
  };
}

export async function loadProductIndex(deps: Deps = {}): Promise<EolProductIndex | null> {
  const r = await fetchLifecycleJson("https://endoflife.date/api/v1/products", {}, deps);
  return r.ok ? parseProductIndex(r.json) : null;
}

export type EolFacts =
  { product: string; label: string; releases: EolRelease[] } | { error: LookupError };
export async function lookupEol(
  name: string,
  override: string | null,
  index: EolProductIndex | null,
  deps: Deps = {},
): Promise<EolFacts> {
  const product = matchProduct(name, override, index);
  if (!product) return { error: index ? "not_found" : "network" };
  const r = await fetchLifecycleJson(
    `https://endoflife.date/api/v1/products/${encodeURIComponent(product)}`,
    {},
    deps,
  );
  if (!r.ok) return { error: r.error };
  return parseProduct(r.json) ?? { error: "bad_reply" };
}

export type AdvisoryFacts =
  { count: number; more: boolean; ids: string[] } | { error: LookupError };
export async function lookupAdvisories(
  ecosystem: Ecosystem,
  name: string,
  deps: Deps = {},
): Promise<AdvisoryFacts> {
  const r = await fetchLifecycleJson(
    "https://api.osv.dev/v1/querybatch",
    {
      method: "POST",
      body: JSON.stringify({ queries: [{ package: { ecosystem, name } }] }),
    },
    deps,
  );
  if (!r.ok) return { error: r.error };
  return parseOsvBatch(r.json) ?? { error: "bad_reply" };
}

export type LicenceFacts = { value: string; version: string } | { error: LookupError };
export async function lookupLicence(
  ecosystem: Ecosystem,
  name: string,
  deps: Deps = {},
): Promise<LicenceFacts> {
  const base = `https://api.deps.dev/v3/systems/${DEPS_SYSTEM[ecosystem]}/packages/${encodeURIComponent(name)}`;
  const pkg = await fetchLifecycleJson(base, {}, deps);
  if (!pkg.ok) return { error: pkg.error };
  const version = defaultVersion(pkg.json);
  if (!version) return { error: "bad_reply" };
  const v = await fetchLifecycleJson(`${base}/versions/${encodeURIComponent(version)}`, {}, deps);
  if (!v.ok) return { error: v.error };
  const value = versionLicence(v.json);
  return value ? { value, version } : { error: "not_found" };
}
