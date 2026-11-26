import type { SupabaseClient } from "@supabase/supabase-js";
import type { Ecosystem } from "./lifecycle";
import {
  cachedResolver,
  loadProductIndex,
  lookupAdvisories,
  lookupEol,
  lookupLicence,
  type Deps,
} from "./lifecycle-fetch";

/**
 * One scheduled lifecycle refresh (`/api/public/jobs/lifecycle-refresh`, switch `lifecycle_data`).
 * Claims the database lease, checks up to `BATCH` technologies (oldest check first), stores each
 * technology's facts as soon as it is done and stops starting new ones near the time budget.
 * `lifecycle_finish` releases the lease and sends due end-of-support notices unless held.
 */
export const BATCH = 10;
export const TIME_BUDGET_MS = 45_000;

type ClaimItem = {
  id: string;
  name: string;
  eolProduct: string | null;
  ecosystem: Ecosystem | null;
  package: string | null;
};
type Claim = { ok: boolean; code?: string; token?: string; items?: ClaimItem[] };

export async function runLifecycleRefresh(
  db: SupabaseClient,
  deps: Deps & { now?: () => number } = {},
): Promise<Record<string, unknown>> {
  const now = deps.now ?? Date.now;
  const started = now();
  const { data, error } = await db.rpc("lifecycle_claim", { _limit: BATCH });
  if (error) throw new Error("lifecycle_claim_failed");
  const claim = (data ?? {}) as Claim;
  if (!claim.ok || !claim.token) return { skipped: claim.code ?? "unavailable" };
  const token = claim.token;
  const items = Array.isArray(claim.items) ? claim.items : [];
  const fetchDeps: Deps = { ...deps, resolve: cachedResolver(deps.resolve) };
  // The product list is needed only to match names without an editor override.
  const index = items.some((i) => !i.eolProduct) ? await loadProductIndex(fetchDeps) : null;
  let checked = 0;
  let licenceChanges = 0;
  let errors = 0;
  let stopped: string | undefined;
  for (const item of items) {
    if (now() - started > TIME_BUDGET_MS) {
      stopped = "time_budget";
      break;
    }
    const facts: Record<string, unknown> = {};
    const pkg = item.ecosystem && item.package ? { eco: item.ecosystem, name: item.package } : null;
    const [eol, advisories, licence] = await Promise.all([
      lookupEol(item.name, item.eolProduct, index, fetchDeps),
      pkg ? lookupAdvisories(pkg.eco, pkg.name, fetchDeps) : null,
      pkg ? lookupLicence(pkg.eco, pkg.name, fetchDeps) : null,
    ]);
    facts["eol"] = eol;
    if (advisories) facts["advisories"] = advisories;
    if (licence) facts["licence"] = licence;
    if ("error" in eol && eol.error !== "not_found") errors++;
    if (advisories && "error" in advisories) errors++;
    if (licence && "error" in licence && licence.error !== "not_found") errors++;
    const rec = await db.rpc("lifecycle_record", { _token: token, _item: item.id, _facts: facts });
    const out = (rec.data ?? {}) as { ok?: boolean; code?: string; licenceChanged?: boolean };
    if (rec.error || !out.ok) {
      stopped = out.code ?? "record_failed";
      if (out.code === "lease_lost") return { checked, stopped };
      continue;
    }
    checked++;
    if (out.licenceChanged) licenceChanges++;
  }
  const fin = await db.rpc("lifecycle_finish", {
    _token: token,
    _result: { checked, licenceChanges, errors, ...(stopped ? { stopped } : {}) },
  });
  if (fin.error) throw new Error("lifecycle_finish_failed");
  return { checked, licenceChanges, errors, ...(stopped ? { stopped } : {}), finish: fin.data };
}
