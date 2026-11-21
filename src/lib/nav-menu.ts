import { featureForPath, isFeatureAllowed, type FeatureFlags } from "./features";
/** Admin-editable top menu. Visibility here is display only; each page keeps its own access checks. */
export type MenuRole = "guest" | "viewer" | "editor" | "admin";
export const MENU_ROLES: MenuRole[] = ["guest", "viewer", "editor", "admin"];

export interface MenuEntry {
  id: string;
  labelEn: string;
  /** Legacy stored Arabic label; kept on save, never shown. */
  labelAr?: string | undefined;
  kind: "page" | "external" | "group";
  to?: string | undefined;
  url?: string | undefined;
  roles: MenuRole[];
  children?: MenuEntry[] | undefined;
}

export const MENU_PAGES: { to: string; en: string }[] = [
  { to: "/", en: "Radar" },
  { to: "/technologies", en: "Technologies" },
  { to: "/history", en: "History" },
  { to: "/compare", en: "Compare" },
  { to: "/inspector", en: "Inspector" },
  { to: "/timeline", en: "Timeline" },
  { to: "/requests", en: "Requests" },
  { to: "/trends", en: "Trends" },
  { to: "/ai-suggest", en: "AI Suggest" },
  { to: "/dependencies", en: "Dependencies" },
  { to: "/reviews", en: "Team workspace" },
  { to: "/notifications", en: "Notifications" },
  { to: "/dashboard", en: "Dashboard" },
  { to: "/security", en: "Security audit" },
  { to: "/cyber-review", en: "Cybersecurity work list" },
  { to: "/monitoring", en: "Error & service monitoring" },
  { to: "/dependency-monitoring", en: "Dependency monitoring" },
  { to: "/manage/committee", en: "Governance committee" },
  { to: "/manage/integrations", en: "Integrations" },
  { to: "/api-docs", en: "API docs" },
  { to: "/manage/help", en: "Help" },
];

const ALL: MenuRole[] = [...MENU_ROLES];
const SIGNED_IN: MenuRole[] = ["viewer", "editor", "admin"];
const STAFF: MenuRole[] = ["editor", "admin"];
const page = (id: string, to: string, roles: MenuRole[] = ALL): MenuEntry => {
  const p = MENU_PAGES.find((x) => x.to === to);
  if (!p) throw new Error("Unknown menu page");
  return { id, kind: "page", to, labelEn: p.en, roles };
};

export const DEFAULT_MENU: MenuEntry[] = [
  page("radar", "/"),
  page("technologies", "/technologies"),
  {
    id: "analyze",
    kind: "group",
    labelEn: "Analyze",
    roles: ALL,
    children: [
      page("ai-suggest", "/ai-suggest", STAFF),
      page("trends", "/trends", STAFF),
      page("history", "/history"),
      page("compare", "/compare"),
      page("inspector", "/inspector"),
      page("dependencies", "/dependencies", STAFF),
      page("committee", "/manage/committee", SIGNED_IN),
    ],
  },
  {
    id: "workspace",
    kind: "group",
    labelEn: "Requests",
    roles: ALL,
    children: [
      page("requests", "/requests", SIGNED_IN),
      page("cyber-review", "/cyber-review", STAFF),
    ],
  },
];

export const MENU_LIMITS = { top: 10, children: 12, label: 40 } as const;

export function roleOf(a: { signedIn: boolean; isAdmin: boolean; canEdit: boolean }): MenuRole {
  if (!a.signedIn) return "guest";
  if (a.isAdmin) return "admin";
  return a.canEdit ? "editor" : "viewer";
}

function entryError(e: MenuEntry, nested: boolean): string | null {
  const name = e.labelEn.trim() || "?";
  if (!e.labelEn.trim()) return `"${name}": a name is required`;
  if (e.labelEn.length > MENU_LIMITS.label) return `"${name}": name is too long`;
  if (!e.roles.length) return `"${name}": choose at least one role`;
  if (e.kind === "page" && !MENU_PAGES.some((p) => p.to === e.to)) return `"${name}": pick a page`;
  if (e.kind === "external") {
    try {
      const url = new URL(e.url ?? "");
      if (url.protocol !== "https:" || url.username || url.password) throw new Error();
    } catch {
      return `"${name}": link must start with https://`;
    }
  }
  if (e.kind === "group") {
    if (nested) return `"${name}": groups cannot contain groups`;
    const kids = e.children ?? [];
    if (!kids.length) return `"${name}": add at least one link to the group`;
    if (kids.length > MENU_LIMITS.children) return `"${name}": too many links`;
    for (const c of kids) {
      const err = entryError(c, true);
      if (err) return err;
    }
  }
  return null;
}

/** Returns the first problem in the menu, or null when it can be saved. */
export function validateMenu(menu: MenuEntry[]): string | null {
  if (!menu.length) return "The menu needs at least one entry";
  if (menu.length > MENU_LIMITS.top) return "Too many top-level entries";
  const ids = menu.flatMap((e) => [e.id, ...(e.children ?? []).map((c) => c.id)]);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length)
    return "Menu entries need unique identifiers";
  for (const e of menu) {
    const err = entryError(e, false);
    if (err) return err;
  }
  return null;
}

/** Move a link without changing identity, visibility or destination; empty source groups are removed. */
export function relocateMenuEntry(
  menu: MenuEntry[],
  id: string,
  parentId: string | null,
): MenuEntry[] {
  const entry = menu.flatMap((e) => [e, ...(e.children ?? [])]).find((e) => e.id === id);
  if (!entry || entry.kind === "group") return menu;
  const currentParent = menu.find((e) => e.children?.some((c) => c.id === id));
  if ((currentParent?.id ?? null) === parentId) return menu;
  const target = parentId ? menu.find((e) => e.id === parentId && e.kind === "group") : null;
  if (parentId && (!target || (target.children?.length ?? 0) >= MENU_LIMITS.children)) return menu;
  const next = menu
    .filter((e) => e.id !== id)
    .map((e) => (e.children ? { ...e, children: e.children.filter((c) => c.id !== id) } : e))
    .filter((e) => e.kind !== "group" || (e.children?.length ?? 0) > 0);
  if (!parentId) {
    if (next.length >= MENU_LIMITS.top) return menu;
    return [...next, entry];
  }
  return next.map((e) =>
    e.id === parentId ? { ...e, children: [...(e.children ?? []), entry] } : e,
  );
}

/** Entries the given role should see; invalid saved menus fall back to the default. Empty groups are hidden. */
export function visibleMenu(
  saved: MenuEntry[] | undefined,
  role: MenuRole,
  _boardMember = false,
  flags: FeatureFlags = {},
  /** Pages the signed-in user's service grants explicitly deny (display only). */
  denied: (path: string) => boolean = () => false,
): MenuEntry[] {
  const cleaned = saved && stripRemovedPages(saved);
  const menu = cleaned && !validateMenu(cleaned) ? cleaned : DEFAULT_MENU;
  const shows = (e: MenuEntry) => {
    const f = e.kind === "page" && e.to ? featureForPath(e.to) : undefined;
    return (
      (!f || isFeatureAllowed(f.key, flags, role)) &&
      e.roles.includes(role) &&
      !(e.kind === "page" && e.to && denied(e.to))
    );
  };
  return menu
    .filter((e) => shows(e))
    .map((e) => (e.kind === "group" ? { ...e, children: (e.children ?? []).filter(shows) } : e))
    .filter((e) => e.kind !== "group" || (e.children?.length ?? 0) > 0);
}

/** Retired pages (Board review; What's New now redirects to History) are dropped at render time from saved menus so the rest of an admin's menu is kept. */
export const REMOVED_PAGES = ["/board", "/board-decisions", "/editions", "/whats-new"];
export function stripRemovedPages(menu: MenuEntry[]): MenuEntry[] {
  return menu
    .filter((e) => !(e.kind === "page" && e.to && REMOVED_PAGES.includes(e.to)))
    .map((e) =>
      e.children
        ? { ...e, children: e.children.filter((c) => !(c.to && REMOVED_PAGES.includes(c.to))) }
        : e,
    );
}
