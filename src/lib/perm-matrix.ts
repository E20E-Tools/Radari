/** Pure rules for the editable Permission Matrix (P4). The database decides access; this only maps rows to cells. */
export type AccessLevel = "inherit" | "none" | "view" | "edit";
export type ServiceLevel = "inherit" | "none" | "read" | "write" | "admin";

export const ACCESS_LEVELS: { value: AccessLevel; label: string }[] = [
  { value: "inherit", label: "From role" },
  { value: "none", label: "No access" },
  { value: "view", label: "View" },
  { value: "edit", label: "Edit" },
];
export const SERVICE_LEVELS: { value: ServiceLevel; label: string }[] = [
  { value: "inherit", label: "From role" },
  { value: "none", label: "No access" },
  { value: "read", label: "Read" },
  { value: "write", label: "Write" },
  { value: "admin", label: "Admin" },
];

export function accessFromRow(
  row: { can_view: boolean; can_edit: boolean } | undefined | null,
): AccessLevel {
  if (!row) return "inherit";
  if (row.can_edit) return "edit";
  return row.can_view ? "view" : "none";
}

/** Expiry input (yyyy-mm-dd) → ISO end of that day UTC, or null. Past dates are rejected. */
export function expiryFromInput(v: string, now = new Date()): string | null | "invalid" {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "invalid";
  const d = new Date(`${v}T23:59:59Z`);
  if (Number.isNaN(d.getTime()) || d <= now) return "invalid";
  return d.toISOString();
}

const MESSAGES: Record<string, string> = {
  forbidden: "Only active admins can change permissions.",
  duplicate_name: "A group with that name already exists.",
  invalid_name: "Group names need 1–80 characters.",
  quadrant_group_protected: "Quadrant groups are created from the quadrants and cannot be deleted.",
  invalid_expiry: "The expiry date must be in the future.",
  invalid_quadrant: "That quadrant no longer exists.",
  invalid_technology: "That technology no longer exists.",
  not_found: "That user or group no longer exists.",
};
export function permErrorMessage(message: string | undefined): string {
  for (const [k, v] of Object.entries(MESSAGES)) if (message?.includes(k)) return v;
  return "Could not save. Please try again.";
}

/** Audit rows carry the group name in `target` for group create/update/delete; recover it for deleted groups. */
export type PermAuditNameRow = {
  action: string;
  subject_type: string | null;
  subject_id: string | null;
  target: string | null;
};

const GROUP_NAME_ACTIONS = new Set(["group_create", "group_update", "group_delete"]);

/**
 * Map group id → latest known name from audit rows (newest first).
 * Lets the change log name a group after deletion while the row keeps the group id for tracking.
 */
export function auditGroupNames(rows: readonly PermAuditNameRow[]): Record<string, string> {
  const names: Record<string, string> = {};
  for (const r of rows) {
    if (
      r.subject_type === "group" &&
      r.subject_id &&
      !names[r.subject_id] &&
      GROUP_NAME_ACTIONS.has(r.action) &&
      typeof r.target === "string" &&
      r.target
    ) {
      names[r.subject_id] = r.target;
    }
  }
  return names;
}

/** Page → service key. Pages not listed are not service-gated (feature, role and database gates still apply). */
export const PATH_SERVICES: [prefix: string, service: string][] = [
  ["/technologies", "technologies.view"],
  ["/tech/", "technologies.view"],
  ["/history", "history.view"],
  ["/compare", "compare.view"],
  ["/inspector", "inspector.view"],
  ["/timeline", "timeline.view"],
  ["/trends", "trends.view"],
  ["/dependencies", "dependencies.view"],
  ["/reviews", "reviews.view"],
  ["/notifications", "notifications.view"],
  ["/dashboard", "dashboard.view"],
  ["/security", "security.view"],
  ["/monitoring", "monitoring.view"],
  ["/manage/committee", "committee.view"],
  ["/api-docs", "api.keys"],
];

export function serviceForPath(path: string): string | undefined {
  const hit = PATH_SERVICES.find(([p]) =>
    p.endsWith("/") ? path.startsWith(p) : path === p || path.startsWith(`${p}/`),
  );
  return hit?.[1];
}

/**
 * True only when the signed-in user's effective level for the page's service is explicitly "none".
 * Unknown levels (signed out, still loading, lookup unavailable) never hide anything: the server stays the authority.
 */
export function isPathDenied(
  path: string,
  levels: Record<string, string> | null | undefined,
): boolean {
  const svc = serviceForPath(path);
  return Boolean(svc && levels && levels[svc] === "none");
}

/** Server-side service check for each gated feature switch (featureGuard). Unlisted features have no service gate. */
export const FEATURE_SERVICES: Record<string, string> = {
  ai: "ai.use",
  ai_analyst: "ai.use",
  ai_assistant: "ai.use",
  ai_classify: "ai.use",
  ai_insights: "ai.use",
  ai_monthly_review: "ai.use",
  ai_trends: "trends.view",
  api_keys: "api.keys",
  governance_committee: "committee.view",
  integrations_center: "integrations.manage",
  webhooks: "integrations.manage",
  reports_activity: "reports.export",
  requests: "requests.submit",
  security_audit: "security.view",
  ops_monitoring: "monitoring.view",
  dependency_monitoring: "monitoring.view",
};
export function serviceForFeature(feature: string): string | undefined {
  return FEATURE_SERVICES[feature];
}
/**
 * Interprets the `perm_require_service` reply. Denied only on an explicit permission_denied;
 * a missing function means the server enforcement is not installed yet (pending activation);
 * any other failure fails closed.
 */
export function serviceCheckOutcome(
  error: { code?: string; message?: string } | null | undefined,
): "allowed" | "denied" | "pending" | "error" {
  if (!error) return "allowed";
  if (error.message?.includes("permission_denied")) return "denied";
  if (error.code === "PGRST202" || error.code === "42883") return "pending";
  return "error";
}
