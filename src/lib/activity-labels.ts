/** Plain-language names for change-log actions and targets (admin_activity rows). */

const EXACT: Record<string, string> = {
  sign_in: "Signed in (unverified browser signal)",
  admin_bootstrap: "Set up the first administrator",
  "admin.denied": "Refused admin attempt",
  "audit.export": "Exported the change log",
  "audit.prune": "Removed expired log rows",
  "user.delete": "Deleted an account",
  "radar_items.insert": "Added a technology",
  "radar_items.update": "Edited a technology",
  "radar_items.delete": "Deleted a technology",
  "radar_items.ring_move": "Moved a technology to another ring",
  "radar_config.insert": "Changed a radar setting",
  "radar_config.update": "Changed a radar setting",
  "radar_config.delete": "Removed a radar setting",
  role_insert: "Gave a person a role",
  role_update: "Changed a person's role",
  role_delete: "Removed a person's role",
  group_create: "Created a group",
  group_update: "Changed a group",
  group_delete: "Deleted a group",
  member_upsert: "Added or changed a group member",
  member_deactivate: "Deactivated a group member",
  api_key_create: "Created an API key",
  api_key_revoke: "Revoked an API key",
  import: "Imported technologies",
  import_replace: "Replaced the radar from an import",
  restore_backup: "Restored a backup",
  restore_snapshot: "Restored an earlier version",
  restore_defaults: "Restored default settings",
  ai_provider_change: "Changed the AI provider or model",
  "ai.price_updated": "Updated AI prices",
  "ai.limits_saved": "Changed AI usage limits",
  "ai.warning_thresholds_updated": "Changed AI spend warnings",
  "ai_suggestion.item.accepted": "Accepted an AI suggestion",
  "feature.toggle": "Switched a feature on or off",
  "governance.git_sync_mode": "Changed the Git sync mode",
  "governance.self_approval": "Changed the self-approval rule",
  "request_sla.save": "Changed request response-time targets",
  "webhook.retry_dead": "Retried failed webhook deliveries",
  "gov.action_saved": "Saved a committee action",
  "gov.circulation_opened": "Sent an item for vote by circulation",
  "gov.decision": "Recorded a committee decision",
  "gov.decision_applied": "Applied a committee decision to the radar",
  "gov.exception_saved": "Saved a policy exception",
  "gov.impact_review": "Reviewed a decision's impact",
  "gov.item_from_request": "Sent a request to the committee",
  "gov.item_saved": "Saved a committee item",
  "gov.item_scheduled": "Put an item on a meeting agenda",
  "gov.item_status": "Changed a committee item's status",
  "gov.meeting_advanced": "Moved a meeting to its next step",
  "gov.meeting_deleted": "Deleted a meeting",
  "gov.meeting_saved": "Saved a meeting",
  "gov.member_saved": "Saved a committee member",
  "gov.minutes_approved": "Approved meeting minutes",
  "gov.recusal": "Recorded a recusal",
  "gov.settings_saved": "Changed committee settings",
};

const PREFIX: [string, string][] = [
  ["email_topic_", "Switched an email topic on or off"],
  ["request_", "Changed a request"],
  ["gov.", "Changed the committee"],
  ["ai", "Changed AI settings"],
  ["integration", "Changed an integration"],
  ["webhook", "Changed a webhook"],
];

export function activityLabel(action: string): string {
  if (EXACT[action]) return EXACT[action];
  const p = PREFIX.find(([k]) => action.startsWith(k));
  if (p) return p[1];
  const words = action
    .replace(/^[a-z]+[._]/, "")
    .replace(/[._]+/g, " ")
    .trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : action;
}

const TABLE: Record<string, string> = {
  gov_items: "Committee item",
  gov_actions: "Committee action",
  gov_meetings: "Meeting",
  gov_members: "Committee member",
  gov_decisions: "Decision",
  gov_exceptions: "Policy exception",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "gov_items:<uuid>" → "Committee item"; bare ids become empty; names are kept. */
export function activityTarget(target: string | null): string {
  if (!target) return "";
  const m = /^([a-z_]+):[0-9a-f-]{36}/i.exec(target);
  if (m) return TABLE[m[1]!] ?? "";
  return UUID.test(target) ? "" : target;
}

/** Splits details into a short summary and before/after lines ("field: old → new"). */
export function activityChanges(details: string | null): { summary: string; changes: string[] } {
  if (!details) return { summary: "", changes: [] };
  const lines = details
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const isChange = (l: string) => /^[A-Za-z][\w.]*: .* → /.test(l);
  const first = lines[0] ?? "";
  if (isChange(first) && !first.includes(" · "))
    return { summary: "", changes: lines.filter(isChange) };
  return { summary: UUID.test(first) ? "" : first, changes: lines.slice(1).filter(isChange) };
}
