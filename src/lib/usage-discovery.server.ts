import type { SupabaseClient } from "@supabase/supabase-js";
import { deadline, raceAbort, readCappedText } from "./http-guard";
import {
  manifestKind,
  mergeFindings,
  parseManifest,
  selectManifests,
  MANIFEST_LIMITS,
} from "./usage-manifests";
import { GITHUB_API, isValidTokenSecret, REPO_NAME, USAGE_SCAN_LIMITS } from "./usage-discovery";

/**
 * Scheduled usage discovery worker (server only). Reads GitHub repositories of connected
 * organizations with a read-only token from a server env secret, parses dependency manifests and
 * stores findings through the lease-fenced service-role RPCs. It never writes the radar.
 *
 * Outbound rules (docs/OUTBOUND-HTTP.md): exact host api.github.com, redirects refused, one
 * end-to-end deadline per run plus a per-request deadline, capped body reads, bounded call count.
 */

type Claim = {
  org_id: string;
  org: string;
  token_secret: string;
  lease: string;
  known: Record<string, string | null>;
};

export interface ScanDeps {
  db: SupabaseClient;
  doFetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  /** Total time budget for the whole run (all organizations). */
  budgetMs?: number;
  maxOrgs?: number;
}

export interface OrgResult {
  org: string;
  status: "complete" | "partial" | "failed" | "lease_lost";
  scanned: number;
  unchanged: number;
  errors: number;
  error?: string;
}

class GitHubError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

class CallBudget {
  used = 0;
  constructor(readonly max: number) {}
  take() {
    if (this.used >= this.max) throw new GitHubError("call_budget");
    this.used++;
  }
}

/** One GET to api.github.com; JSON or raw text, capped, no redirects. */
async function githubGet(
  path: string,
  token: string,
  signal: AbortSignal,
  budget: CallBudget,
  doFetch: typeof fetch,
  opts: { raw?: boolean; maxBytes: number },
): Promise<{ status: number; text: string | null }> {
  budget.take();
  const url = new URL(path, GITHUB_API);
  if (url.origin !== GITHUB_API) throw new GitHubError("bad_url");
  const d = deadline(USAGE_SCAN_LIMITS.requestMs, signal);
  let res: Response | undefined;
  try {
    res = await raceAbort(
      doFetch(url.toString(), {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: opts.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "tech-radar-usage-discovery",
        },
        redirect: "manual",
        signal: d.signal,
      }),
      d.signal,
    );
    if (res.status >= 300 && res.status < 400) return { status: res.status, text: null };
    if (!res.ok) return { status: res.status, text: null };
    return { status: res.status, text: await readCappedText(res, opts.maxBytes, d.signal) };
  } catch (e) {
    if (e instanceof GitHubError) throw e;
    throw new GitHubError(signal.aborted ? "deadline" : d.signal.aborted ? "timeout" : "network");
  } finally {
    d.clear();
    const body = res?.body;
    if (body && !body.locked) void body.cancel().catch(() => undefined);
  }
}

type RepoInfo = { name: string; default_branch: string; pushed_at: string | null };

/** Lists the organization's active (non-fork, non-archived) repositories; bounded by page count. */
async function listRepos(
  org: string,
  token: string,
  signal: AbortSignal,
  budget: CallBudget,
  doFetch: typeof fetch,
): Promise<{ repos: RepoInfo[]; complete: boolean }> {
  const repos: RepoInfo[] = [];
  for (let page = 1; page <= USAGE_SCAN_LIMITS.repoPages; page++) {
    const r = await githubGet(
      `/orgs/${encodeURIComponent(org)}/repos?type=all&per_page=100&page=${page}`,
      token,
      signal,
      budget,
      doFetch,
      { maxBytes: USAGE_SCAN_LIMITS.listBytes },
    );
    if (r.status !== 200 || r.text === null)
      throw new GitHubError(r.text === null && r.status === 200 ? "too_large" : `http_${r.status}`);
    let rows: unknown;
    try {
      rows = JSON.parse(r.text);
    } catch {
      throw new GitHubError("invalid_response");
    }
    if (!Array.isArray(rows)) throw new GitHubError("invalid_response");
    for (const row of rows as Record<string, unknown>[]) {
      if (!row || typeof row !== "object" || row["fork"] === true || row["archived"] === true)
        continue;
      const name = row["name"];
      const branch = row["default_branch"];
      if (typeof name !== "string" || !REPO_NAME.test(name)) continue;
      if (typeof branch !== "string" || !branch || branch.length > 250) continue;
      repos.push({
        name,
        default_branch: branch,
        pushed_at: typeof row["pushed_at"] === "string" ? row["pushed_at"] : null,
      });
    }
    if (rows.length < 100) return { repos, complete: true };
  }
  return { repos, complete: false };
}

const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

/** Reads one repository's manifests. Returns null when the repository could not be read. */
async function scanRepo(
  org: string,
  repo: RepoInfo,
  token: string,
  signal: AbortSignal,
  budget: CallBudget,
  doFetch: typeof fetch,
) {
  const base = `/repos/${encodeURIComponent(org)}/${encodeURIComponent(repo.name)}`;
  const tree = await githubGet(
    `${base}/git/trees/${encodeURIComponent(repo.default_branch)}?recursive=1`,
    token,
    signal,
    budget,
    doFetch,
    { maxBytes: USAGE_SCAN_LIMITS.treeBytes },
  );
  // 409: empty repository. 404: no default branch yet. Both mean "nothing to read".
  if (tree.status === 409 || tree.status === 404)
    return { findings: [], manifests: 0, truncated: false };
  if (tree.status !== 200 || tree.text === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(tree.text);
  } catch {
    return null;
  }
  const entries = (parsed as { tree?: unknown })?.tree;
  if (!Array.isArray(entries)) return null;
  const paths = entries
    .filter(
      (e): e is { path: string; type: string } =>
        !!e && typeof e === "object" && e.type === "blob" && typeof e.path === "string",
    )
    .map((e) => e.path);
  const picked = selectManifests(paths);
  const lists = [];
  for (const path of picked) {
    const file = await githubGet(
      `${base}/contents/${encPath(path)}?ref=${encodeURIComponent(repo.default_branch)}`,
      token,
      signal,
      budget,
      doFetch,
      { raw: true, maxBytes: MANIFEST_LIMITS.fileBytes },
    );
    if (file.status === 200 && file.text !== null) lists.push(parseManifest(path, file.text));
  }
  const merged = mergeFindings(lists);
  const treeTruncated = (parsed as { truncated?: unknown }).truncated === true;
  return {
    findings: merged.findings,
    manifests: picked.length,
    truncated:
      merged.truncated ||
      treeTruncated ||
      paths.filter((p) => manifestKind(p)).length > picked.length,
  };
}

async function scanOrg(
  db: SupabaseClient,
  claim: Claim,
  env: Record<string, string | undefined>,
  signal: AbortSignal,
  doFetch: typeof fetch,
): Promise<OrgResult> {
  const result: OrgResult = {
    org: claim.org,
    status: "complete",
    scanned: 0,
    unchanged: 0,
    errors: 0,
  };
  const finish = async (
    status: "complete" | "partial" | "failed",
    error: string | null,
    seen: string[],
  ) => {
    const { error: e } = await db.rpc("usage_scan_finish", {
      _org_id: claim.org_id,
      _lease: claim.lease,
      _status: status,
      _error: error,
      _seen: seen,
    });
    if (e) return { ...result, status: "lease_lost" as const, error: "lease_lost" };
    return { ...result, status, ...(error ? { error } : {}) };
  };
  const token = isValidTokenSecret(claim.token_secret) ? env[claim.token_secret] : undefined;
  if (!token) return finish("failed", "missing_secret", []);
  const budget = new CallBudget(USAGE_SCAN_LIMITS.callsPerOrg);
  let listing: Awaited<ReturnType<typeof listRepos>>;
  try {
    listing = await listRepos(claim.org, token, signal, budget, doFetch);
  } catch (e) {
    return finish("failed", e instanceof GitHubError ? e.code : "network", []);
  }
  const seen = listing.repos.map((r) => r.name);
  let stopped: string | null = listing.complete ? null : "too_many_repos";
  for (const repo of listing.repos) {
    if (stopped && stopped !== "too_many_repos") break;
    if (
      repo.pushed_at &&
      claim.known[repo.name] &&
      Date.parse(claim.known[repo.name]!) === Date.parse(repo.pushed_at)
    ) {
      result.unchanged++;
      continue;
    }
    let scan: Awaited<ReturnType<typeof scanRepo>>;
    try {
      scan = await scanRepo(claim.org, repo, token, signal, budget, doFetch);
    } catch (e) {
      stopped = e instanceof GitHubError ? e.code : "network";
      break;
    }
    if (!scan) {
      result.errors++;
      continue;
    }
    const { error } = await db.rpc("usage_scan_store_repo", {
      _org_id: claim.org_id,
      _lease: claim.lease,
      _repo: {
        name: repo.name,
        pushed_at: repo.pushed_at,
        manifests: scan.manifests,
        truncated: scan.truncated,
      },
      _findings: scan.findings,
    });
    if (error) {
      // Another worker holds the organization now (or the lease expired): stop writing at once.
      if (/lease_lost/.test(error.message))
        return { ...result, status: "lease_lost", error: "lease_lost" };
      result.errors++;
      continue;
    }
    result.scanned++;
  }
  // Unread or failed repositories are retried next run: they are not stored with the new
  // pushed_at, so they never count as unchanged. A partial run never deletes repositories.
  if (stopped) return finish("partial", stopped, seen);
  if (result.errors) return finish("partial", `repo_errors:${result.errors}`, seen);
  return finish("complete", null, seen);
}

/** Runs one scheduled pass: claims due organizations one at a time until the budget runs out. */
export async function runUsageDiscovery(deps: ScanDeps): Promise<{ orgs: OrgResult[] }> {
  const env = deps.env ?? process.env;
  const doFetch = deps.doFetch ?? fetch;
  const run = deadline(deps.budgetMs ?? USAGE_SCAN_LIMITS.runMs);
  const orgs: OrgResult[] = [];
  try {
    for (let i = 0; i < (deps.maxOrgs ?? USAGE_SCAN_LIMITS.orgsPerRun); i++) {
      if (run.signal.aborted) break;
      const { data, error } = await deps.db.rpc("usage_scan_claim", {
        _lease_seconds: Math.ceil((deps.budgetMs ?? USAGE_SCAN_LIMITS.runMs) / 1000) + 60,
      });
      if (error) throw new Error("claim_failed");
      if (!data) break;
      orgs.push(await scanOrg(deps.db, data as Claim, env, run.signal, doFetch));
    }
  } finally {
    run.clear();
  }
  return { orgs };
}
