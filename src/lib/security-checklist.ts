import type { DependencySummary } from "./dependency-monitoring.functions";

export type CheckState = "ok" | "attention" | "unknown";
export type DepCheck = { state: CheckState; label: string; detail: string };

/** Weekly scan + one missed run of grace before a report counts as stale. */
export const DEP_STALE_DAYS = 15;
const SEVERITIES = ["critical", "high", "moderate", "low", "unknown"] as const;

/**
 * Scan completion, finding severity and freshness are separate facts. Only a fresh, complete
 * report without critical/high findings is "OK"; a failed RPC is unknown, never healthy.
 */
export function dependencyCheck(
  q: { isPending: boolean; isError: boolean; data?: DependencySummary | undefined },
  now = new Date(),
): DepCheck {
  if (q.isPending) return { state: "unknown", label: "checking", detail: "Checking…" };
  if (q.isError || !q.data)
    return { state: "unknown", label: "unknown", detail: "Status could not be loaded." };
  if (!q.data.allowed) return { state: "unknown", label: "unknown", detail: "Not available." };
  const latest = q.data.latest;
  if (!latest) return { state: "attention", label: "no report", detail: "No scan received yet." };
  const ageDays = (now.getTime() - Date.parse(latest.received_at)) / 86_400_000;
  const date = latest.received_at.slice(0, 10);
  if (latest.scan_status !== "complete")
    return {
      state: "attention",
      label: "incomplete",
      detail: `Last scan ${date} was incomplete${latest.incomplete_reasons[0] ? `: ${latest.incomplete_reasons[0]}` : ""}. It does not prove the dependencies are clean.`,
    };
  // Advisories seen in the latest report are its current findings.
  const current = q.data.advisories.filter((a) => a.last_seen_at >= latest.received_at);
  const counts = Object.fromEntries(
    SEVERITIES.map((s) => [s, current.filter((a) => a.severity === s).length]),
  ) as Record<(typeof SEVERITIES)[number], number>;
  const summary = SEVERITIES.filter((s) => counts[s])
    .map((s) => `${counts[s]} ${s}`)
    .join(", ");
  const stale = !(ageDays <= DEP_STALE_DAYS);
  if (counts.critical || counts.high)
    return {
      state: "attention",
      label: "findings",
      detail: `Last scan ${date}: ${summary}.${stale ? " Report is stale." : ""}`,
    };
  if (stale)
    return {
      state: "attention",
      label: "stale",
      detail: `Last complete scan ${date} is older than ${DEP_STALE_DAYS} days.`,
    };
  return {
    state: "ok",
    label: "OK",
    detail: `Last scan ${date}: ${summary || "no known vulnerabilities"}. Coverage is limited to packages the scanners can resolve (URL-installed packages such as xlsx are not covered by advisories).`,
  };
}

/** SSO configured ≠ verified ≠ enforced. No verification evidence is stored, so say so. */
export function ssoStatus(s: {
  ssoEnabled?: boolean | undefined;
  ssoDomain?: string | undefined;
  ssoEnforced?: boolean | undefined;
}): string {
  if (!s.ssoEnabled || !s.ssoDomain) return "SSO not configured";
  return `SSO configured for ${s.ssoDomain}; domain verification not evidenced here; ${s.ssoEnforced ? "enforced for non-admins" : "not enforced"}`;
}
