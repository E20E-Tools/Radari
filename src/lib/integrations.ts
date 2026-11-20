/** Integration Center registry and safe helpers. Secrets live only in server environment variables, never in the database. */
export type ConnectorKey =
  "entra" | "github" | "gitlab" | "jira" | "azure_devops" | "teams" | "slack" | "backstage";

export interface ConnectorDef {
  key: ConnectorKey;
  name: string;
  /** Server secret names that must exist before the connector can be tested. */
  secrets: string[];
  /** Least-privilege scopes to grant on the provider side. */
  scopes: string[];
  /** Non-secret settings an admin may store. */
  fields: { key: string; label: string; placeholder: string }[];
  setup: [string, string][];
}

export const CONNECTORS: ConnectorDef[] = [
  {
    key: "entra",
    name: "Microsoft Entra ID (SSO / provisioning)",
    secrets: ["ENTRA_CLIENT_SECRET"],
    scopes: ["User.Read", "GroupMember.Read.All"],
    fields: [
      {
        key: "tenantId",
        label: "Tenant ID",
        placeholder: "00000000-0000-...",
      },
      {
        key: "clientId",
        label: "Application (client) ID",
        placeholder: "00000000-...",
      },
    ],
    setup: [
      [
        "Register an app in Entra admin center → App registrations.",
        "Register an app in Entra admin center → App registrations.",
      ],
      [
        "Grant only the listed delegated scopes and admin-consent them.",
        "Grant only the listed delegated scopes and admin-consent them.",
      ],
      [
        "Create a client secret and send it to us to store as a server secret ENTRA_CLIENT_SECRET.",
        "Create a client secret and send it to us to store as a server secret ENTRA_CLIENT_SECRET.",
      ],
      [
        "Enter the tenant and client IDs here, then run Test.",
        "Enter the tenant and client IDs here, then run Test.",
      ],
    ],
  },
  {
    key: "github",
    name: "GitHub repository metadata",
    secrets: ["GITHUB_TOKEN"],
    scopes: ["Fine-grained token: Metadata (read), Contents (read) on selected repos"],
    fields: [{ key: "org", label: "Organization", placeholder: "my-org" }],
    setup: [
      [
        "Create a fine-grained personal access token limited to the needed repositories.",
        "Create a fine-grained personal access token limited to the needed repositories.",
      ],
      [
        "Read-only Metadata and Contents permissions only.",
        "Read-only Metadata and Contents permissions only.",
      ],
      [
        "Store it as server secret GITHUB_TOKEN, then run Test.",
        "Store it as server secret GITHUB_TOKEN, then run Test.",
      ],
    ],
  },
  {
    key: "gitlab",
    name: "GitLab repository metadata",
    secrets: ["GITLAB_TOKEN"],
    scopes: ["read_api"],
    fields: [
      {
        key: "baseUrl",
        label: "GitLab URL",
        placeholder: "https://gitlab.com",
      },
      { key: "group", label: "Group", placeholder: "platform" },
    ],
    setup: [
      [
        "Create a group access token with read_api only.",
        "Create a group access token with read_api only.",
      ],
      [
        "Store it as server secret GITLAB_TOKEN, then run Test.",
        "Store it as server secret GITLAB_TOKEN, then run Test.",
      ],
    ],
  },
  {
    key: "jira",
    name: "Jira ticket links",
    secrets: ["JIRA_API_TOKEN"],
    scopes: ["read:jira-work"],
    fields: [
      {
        key: "site",
        label: "Site URL",
        placeholder: "https://company.atlassian.net",
      },
      {
        key: "email",
        label: "Service account email",
        placeholder: "radar-bot@company.com",
      },
    ],
    setup: [
      ["Use a dedicated read-only service account.", "Use a dedicated read-only service account."],
      [
        "Create an API token and store it as JIRA_API_TOKEN.",
        "Create an API token and store it as JIRA_API_TOKEN.",
      ],
    ],
  },
  {
    key: "azure_devops",
    name: "Azure DevOps work items",
    secrets: ["AZDO_PAT"],
    scopes: ["Work Items (Read)"],
    fields: [{ key: "org", label: "Organization", placeholder: "my-org" }],
    setup: [
      [
        "Create a PAT with Work Items (Read) only and a short expiry.",
        "Create a PAT with Work Items (Read) only and a short expiry.",
      ],
      ["Store it as AZDO_PAT, then run Test.", "Store it as AZDO_PAT, then run Test."],
    ],
  },
  {
    key: "teams",
    name: "Microsoft Teams notifications",
    secrets: ["TEAMS_WEBHOOK_URL"],
    scopes: ["Incoming webhook / Workflows for one channel"],
    fields: [
      {
        key: "channel",
        label: "Channel name (for reference)",
        placeholder: "#tech-radar",
      },
    ],
    setup: [
      [
        "Create a Workflows incoming webhook for one channel.",
        "Create a Workflows incoming webhook for one channel.",
      ],
      [
        "Store the URL as TEAMS_WEBHOOK_URL (it is a secret).",
        "Store the URL as TEAMS_WEBHOOK_URL (it is a secret).",
      ],
    ],
  },
  {
    key: "slack",
    name: "Slack notifications",
    secrets: ["SLACK_WEBHOOK_URL"],
    scopes: ["incoming-webhook (one channel)"],
    fields: [
      {
        key: "channel",
        label: "Channel name (for reference)",
        placeholder: "#tech-radar",
      },
    ],
    setup: [
      [
        "Create a Slack app with an incoming webhook for one channel.",
        "Create a Slack app with an incoming webhook for one channel.",
      ],
      ["Store the URL as SLACK_WEBHOOK_URL.", "Store the URL as SLACK_WEBHOOK_URL."],
    ],
  },
  {
    key: "backstage",
    name: "Backstage catalog mapping",
    secrets: ["BACKSTAGE_TOKEN"],
    scopes: ["catalog read"],
    fields: [
      {
        key: "baseUrl",
        label: "Backstage URL",
        placeholder: "https://backstage.company.com",
      },
    ],
    setup: [
      [
        "Create a static external-access token with catalog read only.",
        "Create a static external-access token with catalog read only.",
      ],
      [
        "Store it as BACKSTAGE_TOKEN, then run Test.",
        "Store it as BACKSTAGE_TOKEN, then run Test.",
      ],
    ],
  },
];

export const connectorDef = (k: string) => CONNECTORS.find((c) => c.key === k);

const SECRET_KEY = /(secret|token|password|api_?key|private)/i;
/** Keep only declared, non-secret fields as short strings. */
export function sanitizeConfig(key: string, raw: Record<string, unknown>): Record<string, string> {
  const def = connectorDef(key);
  const out: Record<string, string> = {};
  if (!def) return out;
  for (const f of def.fields) {
    if (SECRET_KEY.test(f.key)) continue;
    const v = raw[f.key];
    if (typeof v === "string" && v.trim()) out[f.key] = v.trim().slice(0, 200);
  }
  return out;
}

export type ConnectorStatus = "not_configured" | "configured" | "ok" | "error";
/** Status is never "ok" without both required secrets and a passing live test. */
export function deriveStatus(
  secretsPresent: boolean,
  test: "pass" | "fail" | "skipped",
): ConnectorStatus {
  if (!secretsPresent) return "not_configured";
  if (test === "pass") return "ok";
  if (test === "fail") return "error";
  return "configured";
}

export interface ExternalRefInput {
  item_id: string;
  provider: string;
  kind: string;
  url: string;
  title?: string;
  external_id?: string;
}
const PROVIDERS = ["github", "gitlab", "jira", "azure_devops", "backstage", "entra", "other"];
const KINDS = ["repository", "ticket", "catalog", "group", "link"];
export function validateExternalRef(r: ExternalRefInput): string | null {
  if (!r.item_id) return "item_required";
  if (!PROVIDERS.includes(r.provider)) return "bad_provider";
  if (!KINDS.includes(r.kind)) return "bad_kind";
  try {
    const u = new URL(r.url);
    if (u.protocol !== "https:" || u.username || u.password) return "https_only";
  } catch {
    return "bad_url";
  }
  if (r.url.length > 500 || (r.title ?? "").length > 200) return "too_long";
  return null;
}

/** A connector save/test must change exactly its own row; zero rows means nothing persisted. */
export function requireUpdatedConnector(rows: { key: string }[] | null | undefined, key: string) {
  if (!rows || !rows.some((r) => r.key === key))
    throw new Error("Connector settings were not saved: no matching connector row.");
}
