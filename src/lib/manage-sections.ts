/**
 * Settings (/manage) information architecture: sections, groups, legacy ids,
 * role visibility and search. Navigation only — every section still renders
 * its own role, MFA, feature, server and database gates.
 */

export type ManageGroupId = "site" | "content" | "people" | "workflow" | "platform";

export interface ManageGroupDef {
  id: ManageGroupId;
  title: string;
  /** One line shown on the Settings landing card. */
  description: string;
}

/** Five groups, ordered by how often admins need them (rebuilt 1 Dec 2026: 25 sections → 14). */
export const MANAGE_GROUPS: ManageGroupDef[] = [
  {
    id: "site",
    title: "Site",
    description: "Name and logo, themes, colours and fonts, the home page and the top menu.",
  },
  {
    id: "content",
    title: "Radar content",
    description: "Technologies, quadrants and rings, import, export and backup.",
  },
  {
    id: "people",
    title: "People & access",
    description: "Users and teams, permissions, sign-in and MFA.",
  },
  {
    id: "workflow",
    title: "Workflow",
    description: "Request rules, the governance committee and compliance.",
  },
  {
    id: "platform",
    title: "AI, integrations & system",
    description: "AI, integrations, notifications and email, system health, activity and reports.",
  },
];

export interface ManageAccess {
  signedIn: boolean;
  isAdmin: boolean;
  canEdit: boolean;
  /** features.allowed(key) */
  allowed: (feature: string) => boolean;
}

export interface ManageTabDef {
  id: string;
  title: string;
  /** Who sees this tab; omitted = everyone who can open the section. */
  visible?: (a: ManageAccess) => boolean;
  /** The feature switch this tab depends on (its status shows in the section header). */
  feature?: string;
}

export interface ManageSectionDef {
  id: string;
  group: ManageGroupId;
  title: string;
  description: string;
  keywords: string[];
  tabs?: ManageTabDef[];
  /** The feature switch the whole section depends on (shown in its header). */
  feature?: string;
  visible: (a: ManageAccess) => boolean;
  /** Description/keywords for non-admins when the section hides admin-only parts from them. */
  member?: { description: string; keywords: string[] };
}

const admin = (a: ManageAccess) => a.signedIn && a.isAdmin;
const adminWith = (feature: string) => (a: ManageAccess) => admin(a) && a.allowed(feature);
/** A section made of tabs opens when at least one of its tabs is visible. */
const anyTab = (tabs: ManageTabDef[]) => (a: ManageAccess) =>
  tabs.some((t) => (t.visible ? t.visible(a) : true));

const SITE_LOOK_TABS: ManageTabDef[] = [
  { id: "identity", title: "Name, logo & About", visible: admin },
  { id: "look", title: "Themes & style", visible: admin },
  { id: "home", title: "Home page", visible: admin, feature: "appearance" },
  { id: "menu", title: "Top menu", visible: admin },
];
const USERS_TABS: ManageTabDef[] = [
  { id: "accounts", title: "Accounts & roles", visible: admin },
  { id: "teams", title: "Teams", visible: adminWith("team_usage"), feature: "team_usage" },
];
const COMMITTEE_TABS: ManageTabDef[] = [
  {
    id: "committee",
    title: "Committee rules",
    visible: adminWith("governance_committee"),
    feature: "governance_committee",
  },
  {
    id: "compliance",
    title: "Compliance",
    visible: adminWith("governance_center"),
    feature: "governance_center",
  },
];
const AI_TABS: ManageTabDef[] = [
  { id: "provider", title: "Provider & limits", visible: adminWith("ai"), feature: "ai" },
  { id: "tools", title: "AI tools", visible: adminWith("ai_insights"), feature: "ai_insights" },
];
const NOTIFY_TABS: ManageTabDef[] = [
  { id: "email", title: "Email", visible: admin },
  {
    id: "channels",
    title: "Channels & digest",
    visible: adminWith("integrations_center"),
    feature: "integrations_center",
  },
];
const HEALTH_TABS: ManageTabDef[] = [
  { id: "status", title: "Status", visible: admin },
  { id: "monitoring", title: "Monitoring", visible: admin },
  { id: "features", title: "Features", visible: admin },
  { id: "architecture", title: "Architecture & diagrams", visible: admin },
  { id: "code-map", title: "Component map", visible: admin },
];
const ACTIVITY_TABS: ManageTabDef[] = [
  { id: "log", title: "Change log", visible: admin },
  {
    id: "reports",
    title: "Reports",
    visible: adminWith("reports_activity"),
    feature: "reports_activity",
  },
  { id: "permissions", title: "Permission changes", visible: admin },
  {
    id: "searches",
    title: "Unmet searches",
    visible: (a) => admin(a) && a.allowed("unmet_searches"),
    feature: "unmet_searches",
  },
  {
    id: "feedback",
    title: "Page feedback",
    visible: (a) => admin(a) && a.allowed("tech_feedback"),
    feature: "tech_feedback",
  },
];

export const MANAGE_SECTIONS: ManageSectionDef[] = [
  {
    id: "site-look",
    group: "site",
    title: "Site look",
    description:
      "Site name, logo and About; themes, colours, fonts and page layouts; the home page and the top menu.",
    keywords: [
      "logo",
      "title",
      "name",
      "footer",
      "brand",
      "credit",
      "about",
      "version",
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
      "motion",
      "settings style",
      "layouts",
      "home",
      "builder",
      "blocks",
      "entry",
      "menu",
      "links",
      "nav",
      "header",
    ],
    tabs: SITE_LOOK_TABS,
    visible: anyTab(SITE_LOOK_TABS),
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
    id: "users",
    group: "people",
    title: "Users & teams",
    description: "Guest access, staff accounts and roles, credential requests, members and teams.",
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
      "team",
      "usage",
    ],
    tabs: USERS_TABS,
    visible: anyTab(USERS_TABS),
  },
  {
    id: "permissions",
    group: "people",
    title: "Permissions",
    description: "Groups, the permission matrix and other access rules.",
    keywords: [
      "matrix",
      "scope",
      "quadrant",
      "committee",
      "managers",
      "access",
      "rights",
      "groups",
      "services",
      "grants",
    ],
    tabs: [
      { id: "groups", title: "Groups" },
      { id: "matrix", title: "Permission matrix" },
      { id: "rules", title: "Other rules" },
    ],
    visible: admin,
  },
  {
    id: "sign-in",
    group: "people",
    title: "Sign-in & security",
    description: "Single sign-on, allowed domains, admin MFA and security viewers.",
    keywords: ["sso", "mfa", "2fa", "domains", "guest", "login", "entra", "security", "viewers"],
    visible: admin,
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
    feature: "requests",
    visible: adminWith("requests"),
  },
  {
    id: "committee",
    group: "workflow",
    title: "Committee & compliance",
    description:
      "Quorum and majority rules for the governance committee, compliance checks and four-eyes review of admin changes.",
    keywords: [
      "meetings",
      "agenda",
      "decisions",
      "actions",
      "quorum",
      "majority",
      "members",
      "compliance",
      "review",
      "four-eyes",
      "checks",
      "publish",
    ],
    tabs: COMMITTEE_TABS,
    visible: anyTab(COMMITTEE_TABS),
  },
  {
    id: "ai",
    group: "platform",
    title: "AI",
    description:
      "AI provider and key, the daily limit for regular users, the usage log, the consistency check and the executive briefing.",
    keywords: [
      "ai",
      "provider",
      "model",
      "key",
      "usage",
      "tokens",
      "limits",
      "consistency",
      "duplicates",
      "briefing",
      "executive",
      "leadership",
    ],
    tabs: AI_TABS,
    visible: anyTab(AI_TABS),
  },
  {
    id: "integrations",
    group: "platform",
    title: "Integrations",
    description: "Code and work tracking, directory, API keys, Git sync and external references.",
    keywords: ["github", "gitlab", "jira", "api", "keys", "git", "directory", "references", "adr"],
    tabs: [
      { id: "dev", title: "Code & work tracking" },
      { id: "directory", title: "Directory" },
      { id: "api", title: "API & Git sync" },
      { id: "refs", title: "External references" },
    ],
    feature: "integrations_center",
    visible: adminWith("integrations_center"),
  },
  {
    id: "notifications",
    group: "platform",
    title: "Notifications & email",
    description:
      "Every email the radar sends, team channels (Slack, Teams, webhooks), the weekly digest and the chat bot.",
    keywords: [
      "email",
      "mail",
      "resend",
      "smtp",
      "notifications",
      "digest",
      "send",
      "webhooks",
      "slack",
      "teams",
      "channels",
      "embed",
      "chat bot",
    ],
    tabs: NOTIFY_TABS,
    visible: anyTab(NOTIFY_TABS),
  },
  {
    id: "health",
    group: "platform",
    title: "System health",
    description:
      "What is running, held or off; security, error and dependency monitoring; the feature switches; architecture diagrams; and the component map.",
    keywords: [
      "status",
      "health",
      "jobs",
      "cron",
      "schedule",
      "backup",
      "version",
      "errors",
      "audit",
      "dependencies",
      "vulnerabilities",
      "logs",
      "switches",
      "flags",
      "toggle",
      "enable",
      "disable",
      "archy",
      "assistant",
      "features",
      "architecture",
      "diagrams",
      "schema",
      "code graph",
      "components",
      "impact",
    ],
    tabs: HEALTH_TABS,
    visible: anyTab(HEALTH_TABS),
  },
  {
    id: "activity",
    group: "platform",
    title: "Activity & reports",
    description:
      "Who changed what and when, radar reports and exports, permission changes, unmet searches and page feedback.",
    keywords: [
      "audit",
      "log",
      "history",
      "activity",
      "who changed",
      "changes",
      "report",
      "export",
      "pdf",
      "word",
      "analytics",
      "visitors",
      "unmet",
      "search",
      "feedback",
      "helpful",
      "votes",
    ],
    tabs: ACTIVITY_TABS,
    visible: anyTab(ACTIVITY_TABS),
  },
  {
    id: "preferences",
    group: "platform",
    title: "My notifications",
    description: "Your weekly digest and request emails.",
    keywords: ["digest", "email", "notifications", "weekly", "personal"],
    // Normally on the Notifications page; shown here only while that page (follows) is off.
    visible: (a) =>
      a.signedIn && !a.allowed("follows") && (a.allowed("weekly_digest") || a.allowed("requests")),
  },
];

/**
 * Account menu "Notifications" (links to My notifications): shown when that link opens something,
 * the Notifications page (follows) or the digest/request-email choices in Settings.
 */
export function showsNotificationsEntry(signedIn: boolean, allowed: (feature: string) => boolean) {
  return signedIn && (allowed("follows") || allowed("weekly_digest") || allowed("requests"));
}

/** Where an old link lands: a section (and tab), or a page outside Settings. */
export type ManageTarget = { section: string; tab?: string } | { href: string };

/**
 * Old /manage?section= ids → where they live now (keeps existing links and bookmarks working).
 * Personal notification preferences live on the Notifications page (see the shell redirect).
 */
export const LEGACY_SECTIONS: Record<string, ManageTarget> = {
  items: { section: "technologies" },
  publishing: { section: "import" },
  backup: { section: "import" },
  branding: { section: "site-look", tab: "identity" },
  about: { section: "site-look", tab: "identity" },
  footer: { section: "site-look", tab: "identity" },
  logo: { section: "site-look", tab: "identity" },
  settings: { section: "site-look", tab: "look" },
  appearance: { section: "site-look", tab: "look" },
  "radar-design": { section: "site-look", tab: "look" },
  "home-page": { section: "site-look", tab: "home" },
  navigation: { section: "site-look", tab: "menu" },
  menu: { section: "site-look", tab: "menu" },
  people: { section: "users", tab: "accounts" },
  teams: { section: "users", tab: "teams" },
  governance: { section: "committee", tab: "compliance" },
  requests: { section: "requests-review" },
  "ai-tools": { section: "ai", tab: "tools" },
  email: { section: "notifications", tab: "email" },
  security: { section: "health", tab: "monitoring" },
  oversight: { section: "health", tab: "monitoring" },
  monitoring: { section: "health", tab: "monitoring" },
  "system-status": { section: "health", tab: "status" },
  features: { section: "health", tab: "features" },
  activity: { section: "activity", tab: "log" },
  "change-log": { section: "activity", tab: "log" },
  reports: { section: "activity", tab: "reports" },
  insights: { section: "activity", tab: "searches" },
};

/** Old tabs that moved to another section (old `section:tab` → new place). */
export const LEGACY_TABS: Record<string, ManageTarget> = {
  "integrations:notify": { section: "notifications", tab: "channels" },
  "permissions:audit": { section: "activity", tab: "permissions" },
  "insights:searches": { section: "activity", tab: "searches" },
  "insights:feedback": { section: "activity", tab: "feedback" },
};

/**
 * Where a /manage URL points today. Current ids pass through; old ids map to their new
 * section and tab (or a page outside Settings); unknown ids pass through and later resolve
 * to the landing page.
 */
export function resolveTarget(raw: string | undefined, rawTab?: string): ManageTarget | null {
  if (!raw) return null;
  const moved = rawTab ? LEGACY_TABS[`${raw}:${rawTab}`] : undefined;
  if (moved) return moved;
  const current = MANAGE_SECTIONS.some((s) => s.id === raw);
  const legacy = current ? undefined : LEGACY_SECTIONS[raw];
  if (!legacy) return { section: raw, ...(rawTab ? { tab: rawTab } : {}) };
  if ("href" in legacy) return legacy;
  const tab = legacy.tab ?? rawTab;
  return { section: legacy.section, ...(tab ? { tab } : {}) };
}

/** Sections the user can open, described (and searchable) only by what they will see there. */
export function visibleSections(a: ManageAccess): ManageSectionDef[] {
  return MANAGE_SECTIONS.filter((s) => s.visible(a)).map((s) => {
    const shown = !a.isAdmin && s.member ? { ...s, ...s.member } : s;
    // Only the tabs this person can open are listed, searched and selectable.
    return s.tabs
      ? { ...shown, tabs: s.tabs.filter((t) => (t.visible ? t.visible(a) : true)) }
      : shown;
  });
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
  const target = resolveTarget(raw);
  if (!target || "href" in target) return null;
  return visibleSections(a).find((s) => s.id === target.section) ?? null;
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
    section: "site-look",
    tab: "look",
    anchor: "look-login",
    keywords: ["sign-in design", "login screen"],
  },
  {
    label: "Site name and logo",
    section: "site-look",
    tab: "identity",
    anchor: "look-brand",
    keywords: ["title"],
  },
  {
    label: "Footer credit links",
    section: "site-look",
    tab: "identity",
    anchor: "look-brand",
    keywords: ["attribution"],
  },
  {
    label: "About dialog (version, developers, updates)",
    section: "site-look",
    tab: "identity",
    anchor: "look-about",
  },
  { label: "Home Page Builder", section: "site-look", tab: "home", keywords: ["layout", "entry"] },
  { label: "Light / dark mode", section: "site-look", tab: "look", anchor: "look-mode" },
  {
    label: "Design theme",
    section: "site-look",
    tab: "look",
    anchor: "look-themes",
    keywords: ["signature"],
  },
  {
    label: "Site colour palette",
    section: "site-look",
    tab: "look",
    anchor: "look-colours",
    keywords: ["color"],
  },
  {
    label: "Site font",
    section: "site-look",
    tab: "look",
    anchor: "look-fonts",
    keywords: ["typeface"],
  },
  { label: "Radar style", section: "site-look", tab: "look", anchor: "look-radar" },
  { label: "Technology details layout", section: "site-look", tab: "look", anchor: "look-details" },
  {
    label: "Page layouts (technology page, GovCom)",
    section: "site-look",
    tab: "look",
    anchor: "look-pages",
    keywords: ["layout", "design", "govcom", "committee", "technology page"],
  },
  {
    label: "Requests page layout (queue, filters, timeline, steps, decision log)",
    section: "site-look",
    tab: "look",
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
    section: "site-look",
    tab: "look",
    anchor: "look-pages",
    keywords: ["committee", "member cards", "timeline", "gantt", "rings", "decisions by quarter"],
  },
  {
    label: "Reports views (figures, daily activity, quadrant mix, quarters)",
    section: "site-look",
    tab: "look",
    anchor: "look-pages",
    keywords: ["reports", "heatmap", "sparkline", "trend", "waffle", "compare quarters"],
  },
  { label: "Motion and animation", section: "site-look", tab: "look", anchor: "look-motion" },
  {
    label: "Settings style (colour design of this page)",
    section: "site-look",
    tab: "look",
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
  { label: "Guest access", section: "users", tab: "accounts", keywords: ["visitors"] },
  {
    label: "Staff accounts and roles",
    section: "users",
    tab: "accounts",
    keywords: ["admin", "editor", "viewer"],
  },
  { label: "Editor quadrant scope", section: "permissions", tab: "rules" },
  { label: "Permission matrix", section: "permissions", tab: "matrix", keywords: ["rights"] },
  { label: "Committee managers", section: "committee", tab: "committee" },
  { label: "Single sign-on (SSO) and allowed domains", section: "sign-in", keywords: ["entra"] },
  { label: "Admin MFA", section: "sign-in", keywords: ["2fa"] },
  { label: "Teams", section: "users", tab: "teams" },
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
  { label: "Governance committee", section: "committee", tab: "committee" },
  {
    label: "Committee quorum and majority rule",
    section: "committee",
    tab: "committee",
    anchor: "committee-rules",
    keywords: ["quorum", "majority", "two-thirds", "unanimous", "vote", "override"],
  },
  { label: "Four-eyes review of admin changes", section: "committee", tab: "compliance" },
  { label: "Weekly digest", section: "notifications", tab: "channels", keywords: ["email"] },
  { label: "AI provider and model", section: "ai", tab: "provider", keywords: ["keys"] },
  {
    label: "AI limit for regular users",
    section: "ai",
    tab: "provider",
    keywords: ["daily", "limit"],
  },
  { label: "AI usage log", section: "ai", tab: "provider", keywords: ["tokens", "requests"] },
  { label: "Webhooks (Slack, Teams)", section: "notifications", tab: "channels" },
  { label: "GitHub / GitLab / Jira", section: "integrations", tab: "dev" },
  { label: "API keys and Git sync", section: "integrations", tab: "api" },
  { label: "External references and ADRs", section: "integrations", tab: "refs" },
  { label: "Feature switches", section: "health", tab: "features", keywords: ["flags", "toggle"] },
  {
    label: "Show first-visit tour",
    section: "health",
    tab: "features",
    keywords: ["onboarding", "adoption", "help"],
  },
  {
    label: "Monthly evaluation reminder",
    section: "health",
    tab: "features",
    anchor: "evaluation-reminder",
    keywords: ["stale", "180 days", "dry run", "recipients", "monthly"],
  },
  {
    label: "Archy assistant",
    section: "health",
    tab: "features",
    keywords: ["ai_assistant", "voice", "greeting"],
  },
  { label: "Navigation menu", section: "site-look", tab: "menu", keywords: ["links"] },
  { label: "Security audit", section: "health", tab: "monitoring" },
  { label: "Error and health monitoring", section: "health", tab: "monitoring" },
  {
    label: "Architecture and database diagrams",
    section: "health",
    tab: "architecture",
    keywords: ["code graph", "schema", "foreign keys", "complexity", "snapshot"],
  },
  {
    label: "Component map and change impact",
    section: "health",
    tab: "code-map",
    keywords: ["components", "dependencies", "imports", "impact", "blast radius", "modules"],
  },
  {
    label: "Dependency monitoring",
    section: "health",
    tab: "monitoring",
    keywords: ["vulnerabilities"],
  },
  {
    label: "Activity log and reports",
    section: "activity",
    tab: "reports",
    keywords: ["export", "pdf"],
  },
  {
    label: "Searches with no results",
    section: "activity",
    tab: "searches",
    keywords: ["unmet", "not found", "zero results", "synonyms"],
  },
  {
    label: "Technology page feedback",
    section: "activity",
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
  const open = new Map(list.map((s) => [s.id, s]));
  const terms = q.split(" ");
  return SETTING_INDEX.filter((e) => {
    const section = open.get(e.section);
    if (!section) return false;
    // A setting on a tab this person cannot open (e.g. a switched-off feature) is not offered.
    if (e.tab && section.tabs && !section.tabs.some((t) => t.id === e.tab)) return false;
    const hay = haystack([e.label, ...(e.keywords ?? [])], translate);
    return terms.every((t) => hay.includes(t));
  });
}

/** Where a search result lives, e.g. "Site look › Top menu"; tabs only when a section has several. */
export function settingPath(
  list: ManageSectionDef[],
  entry: Pick<SettingEntry, "section" | "tab">,
  translate: Translate = (s) => s,
): string | undefined {
  const section = list.find((s) => s.id === entry.section);
  if (!section) return undefined;
  const tab =
    section.tabs && section.tabs.length > 1 && section.tabs.find((t) => t.id === entry.tab);
  return tab ? `${translate(section.title)} › ${translate(tab.title)}` : translate(section.title);
}

/** The feature switch behind the open tab, else behind the section (for the header status). */
export function sectionFeature(section: ManageSectionDef | null, tab?: string): string | undefined {
  if (!section) return undefined;
  return section.tabs?.find((t) => t.id === tab)?.feature ?? section.feature;
}
