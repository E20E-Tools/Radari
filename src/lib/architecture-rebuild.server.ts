import { fetchWithTimeout, OUTBOUND_TIMEOUTS } from "./http-guard";

/**
 * Starts .github/workflows/architecture-diagrams.yml through workflow_dispatch.
 * Outbound rules (docs/OUTBOUND-HTTP.md): fixed host api.github.com, no redirects, 8 s deadline.
 * GITHUB_DIAGRAMS_TOKEN: fine-grained token with "Actions: write" on this repository only.
 * Optional GITHUB_DIAGRAMS_REPO (owner/name) and GITHUB_DIAGRAMS_REF (branch). The token is never
 * logged or returned.
 */
export const DIAGRAMS_WORKFLOW = "architecture-diagrams.yml";
const DEFAULT_REPO = "E20E-Tools/tech-radar-v2";
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const REF = /^[A-Za-z0-9._/-]{1,100}$/;

type Env = Record<string, string | undefined>;

export function rebuildTarget(env: Env = process.env) {
  const token = env["GITHUB_DIAGRAMS_TOKEN"]?.trim() ?? "";
  const repo = env["GITHUB_DIAGRAMS_REPO"]?.trim() || DEFAULT_REPO;
  const ref = env["GITHUB_DIAGRAMS_REF"]?.trim() || "main";
  if (!token || !REPO.test(repo) || !REF.test(ref) || ref.includes("..")) return null;
  return { token, repo, ref };
}

export function diagramsRebuildConfigured(env: Env = process.env): boolean {
  return rebuildTarget(env) !== null;
}

export async function dispatchDiagramsWorkflow(
  env: Env = process.env,
  doFetch: typeof fetch = fetch,
): Promise<
  { ok: true } | { ok: false; error: "not_configured" | "github_refused" | "github_unreachable" }
> {
  const target = rebuildTarget(env);
  if (!target) return { ok: false, error: "not_configured" };
  const url = `https://api.github.com/repos/${target.repo}/actions/workflows/${DIAGRAMS_WORKFLOW}/dispatches`;
  try {
    const res = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${target.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "tech-radar-architecture",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: target.ref }),
        redirect: "manual",
      },
      OUTBOUND_TIMEOUTS.integrationTest,
      doFetch,
    );
    return res.status === 204 ? { ok: true } : { ok: false, error: "github_refused" };
  } catch {
    return { ok: false, error: "github_unreachable" };
  }
}

/** Rebuild requests this admin made in the last hour (from the audit log). Null when unreadable. */
export async function rebuildsLastHour(actor: string): Promise<number | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const { count, error } = await supabaseAdmin
    .from("admin_activity")
    .select("id", { count: "exact", head: true })
    .eq("action", "architecture.rebuild")
    .eq("user_id", actor)
    .gte("created_at", since);
  return error ? null : (count ?? 0);
}
