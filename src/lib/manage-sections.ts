/**
 * Settings (/manage) information architecture: sections, groups, legacy ids,
 * role visibility and search. Navigation only — every section still renders
 * its own role, MFA, feature, server and database gates.
 */

export type ManageGroupId = "site" | "content" | "people" | "workflow" | "ai" | "system";

export interface ManageGroupDef {
  id: ManageGroupId;
  title: string;
  /** One line shown on the Settings landing card. */
  description: string;
}

/** Six groups, ordered by how often admins need them. */
export const MANAGE_GROUPS: ManageGroupDef[] = [
  {
    id: "site",
    title: "Site & appearance",
    description: "Name, logo and About, home page, themes and styles, and the top menu.",
  },
  {
    id: "content",
    title: "Radar content",
    description: "Technologies, quadrants and rings, import, export and backup.",
  },
  {
    id: "people",
    title: "People & access",
    description: "Users and roles, permissions, teams, sign-in and MFA.",
  },
  {
    id: "workflow",
    title: "Workflow",
    description: "Request rules, the governance committee, compliance and your notifications.",
  },
  {
    id: "ai",
    title: "AI & integrations",
    description: "AI provider and limits, webhooks, code tracking, API keys and Git sync.",
  },
  {
    id: "system",
    title: "System",
    description: "Feature switches, monitoring, reports, searches and feedback.",
  },
];

export interface ManageAccess {
  signedIn: boolean;
  isAdmin: boolean;
  canEdit: boolean;
  /** features.allowed(key) */
  allowed: (feature: string) => boolean;
}

export interface ManageSectionDef {
  id: string;
  group: ManageGroupId;
  title: string;
  description: string;
  keywords: string[];
  tabs?: { id: string; title: string }[];
  visible: (a: ManageAccess) => boolean;
  /** Description/keywords for non-admins when the section hides admin-only parts from them. */
  member?: { description: string; keywords: string[] };
}

const admin = (a: ManageAccess) => a.signedIn && a.isAdmin;
const adminWith = (feature: string) => (a: ManageAccess) => admin(a) && a.allowed(feature);

export const MANAGE_SECTIONS: ManageSectionDef[] = [
  {
    id: "branding",
    group: "site",
    title: "Branding & About",
    description: "Site name, logo, footer credit and the Help → About dialog.",
    keywords: [
      "logo",
      "language",
      "title",
      "name",
      "footer",
      "brand",
      "credit",
      "about",
      "version",
      "developers",
      "updates",
    ],
    visible: admin,
  },
  {
    id: "technologies",
    group: "content",
    title: "Technologies",
    description: "Search, edit, move and position the technologies on the radar.",
    keywords: ["items", "blips", "add", "edit", "delete", "bulk", "move", "position", "drag"],
    tabs: [
      { id: "list", title: "List" },
      { id: "position", title: "Position on radar" },
    ],
    visible: (a) => a.signedIn && a.canEdit,
  },
  {
    id: "structure",
    group: "content",
    title: "Radar structure",
    description: "Quadrants, their names and order, and the radar size.",
    keywords: ["quadrants", "categories", "sections", "size", "layout", "rings"],
    visible: admin,
  },
  {
    id: "import",
    group: "content",
    title: "Import & backup",
    description: "Bring technologies in from Excel or this browser, back up, restore and snapshot.",
    keywords: ["excel", "xlsx", "csv", "backup", "restore", "demo", "snapshot", "export", "local"],
    visible: (a) => admin(a) || (a.signedIn && a.canEdit && a.allowed("excel_import")),
  },
  {
    id: "appearance",
    group: "site",
    title: "Appearance",
    description:
      "Themes, light/dark, site colours and font, radar and details styles, motion and the Settings style.",
    keywords: [
      "theme",
      "themes",
      "design",
      "signature",
      "dark",
      "light",
      "colour",
      "color",
      "palette",
      "font",
      "typeface",
      "style",
      "radar",
      "details",
      "panel",
      "indicators",
      "markers",
      "animations",
      "motion",
      "personal",
      "settings style",
      "ocean",
      "midnight",
      "amber",
    ],
    // Everyone follows the saved site look, so only admins can open Appearance.
    visible: admin,
  },
  {
    id: "home-page",
    group: "site",
    title: "Home page",
    description: "Home Page Builder: entry and radar layouts.",
    keywords: ["home", "builder", "layout", "blocks", "entry", "canvas"],
    visible: admin,
  },
  {
    id: "navigation",
    group: "site",
    title: "Top menu",
    description: "Edit, reorder and group the links in the top menu.",
    keywords: ["menu", "links", "nav", "header", "groups"],
    visible: admin,
  },
  {
    id: "users",
    group: "people",
    title: "Users & roles",
    description: "Guest access, staff accounts, credential requests and members.",
    keywords: [
      "guest",
      "accounts",
      "staff",
      "roles",
      "admin",
      "editor",
      "viewer",
      "members",
      "credentials",
    ],
    visible: admin,
  },
  {
    id: "teams",
    group: "people",
    title: "Teams",
    description: "Teams and the technologies they use.",
    keywords: ["team", "usage", "groups"],
    visible: adminWith("team_usage"),
  },
  {
    id: "permissions",
    group: "people",
    title: "Permissions",
    description: "Groups, the permission matrix, other access rules and the permission change log.",
    keywords: [
      "matrix",
      "scope",
      "quadrant",
      "committee",
      "managers",
      "access",
      "rights",
      "groups",
      "audit",
      "services",
      "grants",
    ],
    tabs: [
      { id: "groups", title: "Groups" },
      { id: "matrix", title: "Permission matrix" },
      { id: "rules", title: "Other rules" },
      { id: "audit", title: "Change log" },
    ],
    visible: admin,
  },
  {
    id: "sign-in",
    group: "people",
    title: "Sign-in & MFA",
    description: "Single sign-on, allowed domains, admin MFA and security viewers.",
    keywords: ["sso", "mfa", "2fa", "domains", "guest", "login", "entra", "security", "viewers"],
    visible: admin,
  },
  {
    id: "governance",
    group: "workflow",
    title: "Compliance",
    description: "Compliance status, pre-publish checks and four-eyes review of admin changes.",
    keywords: ["compliance", "review", "four-eyes", "checks", "publish"],
    visible: adminWith("governance_center"),
  },
  {
    id: "committee",
    group: "workflow",
    title: "Committee",
    description: "Quorum, majority and item requirements for the governance committee.",
    keywords: ["meetings", "agenda", "decisions", "actions", "quorum", "majority", "members"],
    visible: adminWith("governance_committee"),
  },
  {
    id: "requests-review",
    group: "workflow",
    title: "Requests",
    description:
      "Response-time targets, public holidays and approval rules for technology requests; decisions happen on the Requests page.",
    keywords: [
      "requests",
      "approve",
      "reject",
      "proposals",
      "decisions",
      "sla",
      "response time",
      "targets",
      "working days",
      "public holidays",
      "eid",
      "policy",
      "self-approval",
      "reopen",
      "git sync",
    ],
    visible: adminWith("requests"),
  },
  {
    id: "ai",
    group: "ai",
    title: "AI",
    description: "AI provider and key, the daily limit for regular users, and the usage log.",
    keywords: ["ai", "provider", "model", "key", "usage", "tokens", "limits"],
    visible: adminWith("ai"),
  },
  {
    id: "ai-tools",
    group: "ai",
    title: "AI tools",
    description: "Radar consistency check and the executive briefing for leadership.",
    keywords: [
      "consistency",
      "duplicates",
      "briefing",
      "executive",
      "summary",
      "report",
      "leadership",
    ],
    visible: adminWith("ai_insights"),
  },
  {
    id: "integrations",
    group: "ai",
    title: "Integrations",
    description: "Notifications, code and work tracking, directory, API keys and Git sync.",
    keywords: ["webhooks", "slack", "teams", "github", "gitlab", "jira", "api", "keys", "git"],
    tabs: [
      { id: "notify", title: "Notifications" },
      { id: "dev", title: "Code & work tracking" },
      { id: "directory", title: "Directory" },
      { id: "api", title: "API & Git sync" },
      { id: "refs", title: "External references" },
    ],
    visible: adminWith("integrations_center"),
  },
  {
    id: "monitoring",
    group: "system",
    title: "Monitoring",
    description: "Security audit, error and service monitoring, and dependency monitoring.",
    keywords: ["audit", "errors", "health", "dependencies", "vulnerabilities", "logs"],
    visible: admin,
  },
  {
    id: "features",
    group: "system",
    title: "Features",
    description: "Switch app features on or off and see what each one affects.",
    keywords: ["switches", "flags", "toggle", "enable", "disable", "archy", "assistant"],
    visible: admin,
  },
  {
    id: "reports",
    group: "system",
    title: "Reports",
    description: "Filter and export radar reports, activity and AI cost.",
    keywords: ["report", "export", "pdf", "word", "activity", "analytics", "visitors"],
    visible: adminWith("reports_activity"),
  },
  {
    id: "system-status",
    group: "system",
    title: "System status",
    description:
      "What is running, held or off: version, email, committee notices, jobs, errors and backups.",
    keywords: [
      "status",
      "health",
      "jobs",
      "cron",
      "schedule",
      "email",
      "backup",
      "version",
      "errors",
    ],
    visible: admin,
  },
  {
    id: "change-log",
    group: "system",
    title: "Change log",
    description:
      "Who changed what and when: technologies, settings, people, requests, features and email.",
    keywords: ["audit", "log", "history", "activity", "who changed", "changes"],
    visible: admin,
  },
  {
    id: "insights",
    group: "system",
    title: "Search & feedback",
    description: "Searches with no results and “Was this page helpful?” answers.",
    keywords: ["unmet", "search", "not found", "feedback", "helpful", "votes", "comments"],
    tabs: [
      { id: "searches", title: "Unmet searches" },
      { id: "feedback", title: "Page feedback" },
    ],
    visible: (a) => admin(a) && (a.allowed("unmet_searches") || a.allowed("tech_feedback")),
  },
  {
    id: "email",
    group: "workflow",
    title: "Email",
    description:
      "Every email the radar sends: who gets it, a preview, a test and an on/off switch.",
    keywords: ["email", "mail", "resend", "smtp", "notifications", "digest", "send"],
    visible: admin,
  },
  {
    id: "preferences",
    group: "workflow",
    title: "My notifications",
    description: "Your weekly digest and email preferences.",
    keywords: ["digest", "email", "notifications", "weekly", "personal"],
    visible: (a) => a.signedIn && a.allowed("weekly_digest"),
  },
];

/** Old /manage?section= ids → new section ids (keeps existing links working). */
export const LEGACY_SECTIONS: Record<string, string> = {
  items: "technologies",
  publishing: "import",
  settings: "appearance",
  branding: "branding",
  about: "branding",
  footer: "branding",
  logo: "branding",
  security: "monitoring",
  activity: "reports",
  notifications: "preferences",
  backup: "import",
  menu: "navigation",
  "radar-design": "appearance",
  integrations: "integrations",
  ai: "ai",
  people: "users",
  oversight: "monitoring",
  governance: "governance",
  reports: "reports",
  committee: "committee",
  requests: "requests-review",
};

/** Sections the user can open, described (and searchable) only by what they will see there. */
export function visibleSections(a: ManageAccess): ManageSectionDef[] {
  return MANAGE_SECTIONS.filter((s) => s.visible(a)).map((s) =>
    !a.isAdmin && s.member ? { ...s, ...s.member } : s,
  );
}

/** Landing card status: how many sections of a group this person can open. */
export function groupsWithSections(list: ManageSectionDef[]) {
  return MANAGE_GROUPS.map((g) => ({
    group: g,
    sections: list.filter((s) => s.group === g.id),
  })).filter((g) => g.sections.length > 0);
}

/** Old ids that used to open a section but now open the Settings landing page. */
export const LANDING_IDS = new Set(["overview", "home", ""]);

/**
 * Picks the section to show from the URL id (new or legacy). No id, a landing
 * id, or a section the user cannot open → null (the Settings landing page).
 */
export function resolveSection(raw: string | undefined, a: ManageAccess): ManageSectionDef | null {
  if (!raw || LANDING_IDS.has(raw)) return null;
  const mapped = LEGACY_SECTIONS[raw] ?? raw;
  return visibleSections(a).find((s) => s.id === mapped) ?? null;
}

/** Valid sub-tab for a section, falling back to its first tab. */
export function resolveTab(section: ManageSectionDef | null, raw: string | undefined) {
  if (!section?.tabs?.length) return undefined;
  return section.tabs.find((t) => t.id === raw)?.id ?? section.tabs[0]?.id;
}

/** Fold case and whitespace so queries ignore case. */
export function normalizeSearch(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

type Translate = (text: string) => string;
/** Both the English source and its translation are searchable from one registry. */
function haystack(parts: (string | undefined)[], translate?: Translate): string {
  const words = parts.filter((p): p is string => !!p);
  return normalizeSearch(
    [...words, ...(translate ? words.map((w) => translate(w)) : [])].join(" "),
  );
}

export function filterSections(
  list: ManageSectionDef[],
  query: string,
  translate?: Translate,
): ManageSectionDef[] {
  const q = normalizeSearch(query);
  if (!q) return list;
  const terms = q.split(" ");
  return list.filter((s) => {
    const hay = haystack(
      [s.title, s.description, ...s.keywords, ...(s.tabs?.map((t) => t.title) ?? [])],
      translate,
    );
    return terms.every((t) => hay.includes(t));
  });
}

/** Individual settings the landing search can jump to (section + optional tab/anchor). */
export interface SettingEntry {
  label: string;
  section: string;
  tab?: string;
  anchor?: string;
  keywords?: string[];
}

export const SETTING_INDEX: SettingEntry[] = [
  {
    label: "Sign-in screen",
    section: "appearance",
    anchor: "look-login",
    keywords: ["sign-in design", "login screen"],
  },
  { label: "Site name and logo", section: "branding", anchor: "look-brand", keywords: ["title"] },
  {
    label: "Footer credit links",
    section: "branding",
    anchor: "look-brand",
    keywords: ["attribution"],
  },
  {
    label: "About dialog (version, developers, updates)",
    section: "branding",
    anchor: "look-about",
  },
  { label: "Home Page Builder", section: "home-page", keywords: ["layout", "entry"] },
  { label: "Light / dark mode", section: "appearance", anchor: "look-mode" },
  { label: "Design theme", section: "appearance", anchor: "look-themes", keywords: ["signature"] },
  {
    label: "Site colour palette",
    section: "appearance",
    anchor: "look-colours",
    keywords: ["color"],
  },
  { label: "Site font", section: "appearance", anchor: "look-fonts", keywords: ["typeface"] },
  { label: "Radar style", section: "appearance", anchor: "look-radar" },
  { label: "Technology details layout", section: "appearance", anchor: "look-details" },
  {
    label: "Page layouts (technology page, GovCom)",
    section: "appearance",
    anchor: "look-pages",
    keywords: ["layout", "design", "govcom", "committee", "technology page"],
  },
  {
    label: "Requests page layout (queue, filters, timeline, steps, decision log)",
    section: "appearance",
    anchor: "look-pages",
    keywords: [
      "requests",
      "review queue",
      "inbox",
      "board",
      "kanban",
      "filter menu",
      "activity tabs",
    ],
  },
  {
    label: "GovCom parts (meeting steps, attendance, team, execution, targets)",
    section: "appearance",
    anchor: "look-pages",
    keywords: ["committee", "member cards", "timeline", "gantt", "rings", "decisions by quarter"],
  },
  {
    label: "Reports views (figures, daily activity, quadrant mix, quarters)",
    section: "appearance",
    anchor: "look-pages",
    keywords: ["reports", "heatmap", "sparkline", "trend", "waffle", "compare quarters"],
  },
  { label: "Motion and animation", section: "appearance", anchor: "look-motion" },
  {
    label: "Settings style (colour design of this page)",
    section: "appearance",
    anchor: "look-settings-style",
  },
  { label: "Technologies list", section: "technologies", tab: "list" },
  {
    label: "Position technologies on the radar",
    section: "technologies",
    tab: "position",
    keywords: ["drag"],
  },
  { label: "Quadrants and rings", section: "structure", keywords: ["categories", "size"] },
  { label: "Excel import / export", section: "import", keywords: ["xlsx", "csv"] },
  { label: "Backup, restore and snapshots", section: "import" },
  { label: "Guest access", section: "users", keywords: ["visitors"] },
  { label: "Staff accounts and roles", section: "users", keywords: ["admin", "editor", "viewer"] },
  { label: "Editor quadrant scope", section: "permissions" },
  { label: "Permission matrix", section: "permissions", keywords: ["rights"] },
  { label: "Committee managers", section: "committee" },
  { label: "Single sign-on (SSO) and allowed domains", section: "sign-in", keywords: ["entra"] },
  { label: "Admin MFA", section: "sign-in", keywords: ["2fa"] },
  { label: "Teams", section: "teams" },
  { label: "Request review queue", section: "requests-review" },
  {
    label: "Governance policy",
    section: "requests-review",
    anchor: "governance-policy",
    keywords: ["self-approval", "reopen", "financial", "sla", "quorum"],
  },
  { label: "Git sync (CI/CD)", section: "requests-review", anchor: "git-sync-mode" },
  {
    label: "Public holidays",
    section: "requests-review",
    anchor: "public-holidays",
    keywords: ["eid", "national day", "founding day", "working days", "calendar"],
  },
  { label: "Governance committee", section: "committee" },
  {
    label: "Committee quorum and majority rule",
    section: "committee",
    anchor: "committee-rules",
    keywords: ["quorum", "majority", "two-thirds", "unanimous", "vote", "override"],
  },
  { label: "Four-eyes review of admin changes", section: "governance" },
  { label: "Weekly digest", section: "preferences", keywords: ["email"] },
  { label: "AI provider and model", section: "ai", keywords: ["keys"] },
  { label: "AI limit for regular users", section: "ai", keywords: ["daily", "limit"] },
  { label: "AI usage log", section: "ai", keywords: ["tokens", "requests"] },
  { label: "Webhooks (Slack, Teams)", section: "integrations", tab: "notify" },
  { label: "GitHub / GitLab / Jira", section: "integrations", tab: "dev" },
  { label: "API keys and Git sync", section: "integrations", tab: "api" },
  { label: "External references and ADRs", section: "integrations", tab: "refs" },
  { label: "Feature switches", section: "features", keywords: ["flags", "toggle"] },
  {
    label: "Show first-visit tour",
    section: "features",
    keywords: ["onboarding", "adoption", "help"],
  },
  {
    label: "Monthly evaluation reminder",
    section: "features",
    anchor: "evaluation-reminder",
    keywords: ["stale", "180 days", "dry run", "recipients", "monthly"],
  },
  {
    label: "Archy assistant",
    section: "features",
    keywords: ["ai_assistant", "voice", "greeting"],
  },
  { label: "Navigation menu", section: "navigation", keywords: ["links"] },
  { label: "Security audit", section: "monitoring" },
  { label: "Error and health monitoring", section: "monitoring" },
  { label: "Dependency monitoring", section: "monitoring", keywords: ["vulnerabilities"] },
  { label: "Activity log and reports", section: "reports", keywords: ["export", "pdf"] },
  {
    label: "Searches with no results",
    section: "insights",
    tab: "searches",
    keywords: ["unmet", "not found", "zero results", "synonyms"],
  },
  {
    label: "Technology page feedback",
    section: "insights",
    tab: "feedback",
    keywords: ["helpful", "votes", "comments", "monthly summary"],
  },
];

/** Settings (not just sections) matching the query, limited to sections the user can open. */
export function searchSettings(
  list: ManageSectionDef[],
  query: string,
  translate?: Translate,
): SettingEntry[] {
  const q = normalizeSearch(query);
  if (!q) return [];
  const open = new Set(list.map((s) => s.id));
  const terms = q.split(" ");
  return SETTING_INDEX.filter((e) => {
    if (!open.has(e.section)) return false;
    const hay = haystack([e.label, ...(e.keywords ?? [])], translate);
    return terms.every((t) => hay.includes(t));
  });
}
