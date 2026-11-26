/**
 * Ticketing connector (Jira Cloud / Azure DevOps): pure rules shared by the server, the job and
 * the settings card. Credentials are server env secrets only; the database keeps non-secret,
 * strictly shaped target settings that these same rules (and SQL CHECKs) validate, so the only
 * hosts a token is ever sent to are `<site>.atlassian.net` and `dev.azure.com`.
 */

export type TicketProvider = "jira" | "azure_devops";
export const TICKET_PROVIDERS: readonly TicketProvider[] = ["jira", "azure_devops"];

export const TICKET_EVENTS = [
  "committee_approved",
  "committee_rejected",
  "committee_changes_requested",
  "ring_hold",
] as const;
export type TicketEvent = (typeof TICKET_EVENTS)[number];
export const TICKET_EVENT_LABELS: Record<TicketEvent, string> = {
  committee_approved: "Committee approved (incl. with conditions)",
  committee_rejected: "Committee rejected",
  committee_changes_requested: "Committee requested changes",
  ring_hold: "Technology moved to Hold",
};

/** Server env secret names (values never reach the database or the browser). */
export const TICKET_SECRETS: Record<TicketProvider, readonly string[]> = {
  jira: ["TICKETING_JIRA_EMAIL", "TICKETING_JIRA_API_TOKEN"],
  azure_devops: ["TICKETING_AZDO_PAT"],
};

/** After this many failed attempts a ticket is parked as "dead" until an admin retries it. */
export const MAX_TICKET_ATTEMPTS = 5;

export interface TicketTarget {
  provider: TicketProvider | null;
  jira_site: string | null;
  jira_project: string | null;
  jira_issue_type: string | null;
  azdo_org: string | null;
  azdo_project: string | null;
  azdo_work_item_type: string | null;
}

// Mirrors the CHECK constraints in drizzle/migrations/0149_ticketing_chat_integrations.sql.
export const TARGET_RULES = {
  jira_site: /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$/,
  jira_project: /^[A-Z][A-Z0-9_]{1,9}$/,
  jira_issue_type: /^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$/,
  azdo_org: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,48}[A-Za-z0-9])?$/,
  azdo_project: /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/,
  azdo_work_item_type: /^[A-Za-z0-9][A-Za-z0-9 _-]{0,59}$/,
} as const;

const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Normalises admin input to the stored shape (site lower-case, project key upper-case). */
export function normaliseTarget(raw: Record<string, unknown>): TicketTarget {
  const provider = TICKET_PROVIDERS.includes(raw["provider"] as TicketProvider)
    ? (raw["provider"] as TicketProvider)
    : null;
  return {
    provider,
    jira_site:
      clean(raw["jira_site"])
        ?.toLowerCase()
        .replace(/^https:\/\//, "")
        .replace(/\/+$/, "") ?? null,
    jira_project: clean(raw["jira_project"])?.toUpperCase() ?? null,
    jira_issue_type: clean(raw["jira_issue_type"]),
    azdo_org: clean(raw["azdo_org"]),
    azdo_project: clean(raw["azdo_project"]),
    azdo_work_item_type: clean(raw["azdo_work_item_type"]),
  };
}

/** Field-level problems (empty = valid). Fields of the other provider are only shape-checked. */
export function targetErrors(t: TicketTarget): string[] {
  const errors: string[] = [];
  for (const [key, rule] of Object.entries(TARGET_RULES) as [keyof typeof TARGET_RULES, RegExp][]) {
    const v = t[key];
    if (v !== null && !rule.test(v)) errors.push(key);
  }
  const need =
    t.provider === "jira"
      ? (["jira_site", "jira_project", "jira_issue_type"] as const)
      : t.provider === "azure_devops"
        ? (["azdo_org", "azdo_project", "azdo_work_item_type"] as const)
        : [];
  for (const k of need) if (!t[k] && !errors.includes(k)) errors.push(k);
  return errors;
}
export const targetComplete = (t: TicketTarget) => t.provider !== null && !targetErrors(t).length;

/** Fixed API addresses built only from validated settings. */
export function ticketApi(t: TicketTarget) {
  if (!targetComplete(t)) return null;
  if (t.provider === "jira") {
    const base = `https://${t.jira_site}`;
    return {
      create: `${base}/rest/api/3/issue`,
      test: `${base}/rest/api/3/project/${encodeURIComponent(t.jira_project!)}`,
      status: (key: string) => `${base}/rest/api/3/issue/${encodeURIComponent(key)}?fields=status`,
      browse: (key: string) => `${base}/browse/${encodeURIComponent(key)}`,
    };
  }
  const org = encodeURIComponent(t.azdo_org!);
  const project = encodeURIComponent(t.azdo_project!);
  const base = `https://dev.azure.com/${org}`;
  return {
    create: `${base}/${project}/_apis/wit/workitems/$${encodeURIComponent(t.azdo_work_item_type!)}?api-version=7.1`,
    test: `${base}/_apis/projects/${project}?api-version=7.1`,
    status: (key: string) =>
      `${base}/${project}/_apis/wit/workitems/${encodeURIComponent(key)}?fields=System.State&api-version=7.1`,
    browse: (key: string) => `${base}/${project}/_workitems/edit/${encodeURIComponent(key)}`,
  };
}

/** Public-safe facts the database queued (see the SQL triggers). */
export interface TicketSummary {
  name?: string;
  outcome?: string;
  ref?: number;
  proposedRing?: string;
  decision?: string;
  conditions?: string;
  conditionExpires?: string;
  fromRing?: string;
  toRing?: string;
  reason?: string;
  decidedAt?: string;
}
export interface TicketRow {
  id: number;
  event: TicketEvent;
  item_id: string | null;
  summary: TicketSummary;
}

const ringName = (r?: string) => (r ? r.charAt(0).toUpperCase() + r.slice(1) : "");
const OUTCOME: Record<string, string> = {
  approved: "Approved",
  approved_with_conditions: "Approved with conditions",
  rejected: "Rejected",
  changes_requested: "Changes requested",
};
/** Strips control characters and caps length (ticket fields are plain text). */
const plain = (s: unknown, max: number) =>
  // eslint-disable-next-line no-control-regex
  typeof s === "string" ? s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").slice(0, max) : "";

export function ticketLink(row: Pick<TicketRow, "item_id">, site: string): string {
  return row.item_id ? `${site}/tech/${encodeURIComponent(row.item_id)}` : `${site}/decisions`;
}

/** Title and labelled lines shared by both providers. */
export function ticketContent(row: TicketRow, site: string) {
  const s = row.summary ?? {};
  const name = plain(s.name, 150) || plain(row.item_id, 150) || "Technology";
  const link = ticketLink(row, site);
  const title =
    row.event === "ring_hold"
      ? `[Tech Radar] ${name} moved to Hold`
      : `[Tech Radar] Committee decision: ${name} — ${OUTCOME[s.outcome ?? ""] ?? "Decision"}`;
  const lines: [string, string][] = [["Technology", name]];
  if (row.event === "ring_hold") {
    lines.push(["Move", `${ringName(s.fromRing) || "—"} → Hold`]);
    if (s.reason) lines.push(["Reason", plain(s.reason, 1000)]);
  } else {
    lines.push(["Decision", OUTCOME[s.outcome ?? ""] ?? "Recorded"]);
    if (s.ref) lines.push(["Committee item", `#${s.ref}`]);
    if (s.proposedRing) lines.push(["Proposed ring", ringName(s.proposedRing)]);
    lines.push(["Decision text", s.decision ? plain(s.decision, 2000) : "Not public"]);
    if (s.conditions)
      lines.push([
        "Conditions",
        `${plain(s.conditions, 1000)}${s.conditionExpires ? ` (until ${plain(s.conditionExpires, 10)})` : ""}`,
      ]);
  }
  if (s.decidedAt) lines.push(["Date", plain(s.decidedAt, 10)]);
  lines.push(["Link", link]);
  return { title: plain(title, 250), lines, link };
}

/** Jira Cloud REST v3 issue (Atlassian Document Format description). */
export function jiraIssueBody(row: TicketRow, t: TicketTarget, site: string) {
  const c = ticketContent(row, site);
  return {
    fields: {
      project: { key: t.jira_project },
      issuetype: { name: t.jira_issue_type },
      summary: c.title,
      labels: ["tech-radar", row.event.replace(/_/g, "-")],
      description: {
        type: "doc",
        version: 1,
        content: c.lines.map(([label, value]) => ({
          type: "paragraph",
          content: [
            { type: "text", text: `${label}: `, marks: [{ type: "strong" }] },
            label === "Link"
              ? { type: "text", text: value, marks: [{ type: "link", attrs: { href: value } }] }
              : { type: "text", text: value || "—" },
          ],
        })),
      },
    },
  };
}

const html = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Azure DevOps work item JSON Patch (HTML description, every value escaped). */
export function azdoWorkItemBody(row: TicketRow, site: string) {
  const c = ticketContent(row, site);
  const description = c.lines
    .map(([label, value]) =>
      label === "Link"
        ? `<p><b>${label}:</b> <a href="${html(value)}">${html(value)}</a></p>`
        : `<p><b>${html(label)}:</b> ${html(value || "—")}</p>`,
    )
    .join("");
  return [
    { op: "add", path: "/fields/System.Title", value: c.title },
    { op: "add", path: "/fields/System.Description", value: description },
    { op: "add", path: "/fields/System.Tags", value: `tech-radar; ${row.event}` },
  ];
}

/** Reads the created ticket key and status; the link is rebuilt from settings, never trusted. */
export function parseCreated(
  provider: TicketProvider,
  body: unknown,
): { key: string; status: string } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (provider === "jira") {
    const key = typeof b["key"] === "string" ? b["key"] : "";
    return /^[A-Z][A-Z0-9_]{1,9}-\d{1,9}$/.test(key) ? { key, status: "Created" } : null;
  }
  const id = b["id"];
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) return null;
  return { key: String(id), status: parseStatus("azure_devops", b) ?? "New" };
}

export function parseStatus(provider: TicketProvider, body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const fields = (body as { fields?: Record<string, unknown> }).fields;
  if (!fields || typeof fields !== "object") return null;
  const raw =
    provider === "jira"
      ? (fields["status"] as { name?: unknown } | undefined)?.name
      : fields["System.State"];
  return typeof raw === "string" && raw.trim() ? plain(raw.trim(), 60) : null;
}

/** Retry wait for a failed call: the provider's Retry-After when given, else exponential. */
export function ticketRetrySeconds(
  attempts: number,
  retryAfter: string | null,
  now = Date.now(),
): number {
  if (retryAfter) {
    const s = Number(retryAfter);
    const ms = Number.isFinite(s) ? s * 1000 : Date.parse(retryAfter) - now;
    if (Number.isFinite(ms) && ms > 0) return Math.min(86_400, Math.max(60, Math.ceil(ms / 1000)));
  }
  return Math.min(86_400, 60 * 2 ** Math.max(0, attempts));
}
