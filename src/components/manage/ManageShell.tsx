import { SETTINGS_ANCHOR_EVENT } from "@/lib/settings-anchor";
import { useI18n } from "@/lib/i18n";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import { Link, useBlocker, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  Bell,
  Blocks,
  ChartNoAxesCombined,
  Gavel,
  KeyRound,
  Landmark,
  LayoutGrid,
  Home,
  Bot,
  Radar,
  ChevronRight,
  History,
  Gauge,
  Palette,
  Scale,
  Sparkles,
  Users,
  Mail,
  Workflow,
  Save,
  Undo2,
  ArrowUp,
  Star,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/analyze/parts";
import { Skeleton } from "@/components/ui/skeleton";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { useRadarStore } from "@/lib/radar-store";
import { computeIndicators, indicatorKinds } from "@/lib/radar-indicators";
import {
  MANAGE_GROUPS,
  MANAGE_SECTIONS,
  groupsWithSections,
  resolveSection,
  resolveTab,
  resolveTarget,
  sectionFeature,
  visibleSections,
  type ManageAccess,
  type ManageGroupId,
  type ManageSectionDef,
} from "@/lib/manage-sections";
import { FEATURES, featureState, isFeatureAllowed } from "@/lib/features";
import { SETTINGS_STYLES, useSettingsStyle } from "@/lib/settings-style";
import {
  keepsFormsMounted,
  saveControlsState,
  UnsavedContext,
  type UnsavedForm,
} from "./unsaved-context";
import { SettingsSearch } from "./SettingsSearch";
import { SectionBoundary } from "./SectionBoundary";
import { FeatureStatusChip } from "./FeatureStatusChip";
import {
  RECENT_SETTINGS_KEY,
  FAVORITE_SETTINGS_LIMIT,
  favoriteLimitReached,
  favoriteSections,
  favoriteSettingsKey,
  hiddenFavoriteCount,
  recentSections,
  rememberSection,
  saveForms,
  toggleFavoriteSection,
} from "./settings-session";
import type { SectionProps } from "./section-props";

const named = <K extends string>(
  load: () => Promise<Record<K, ComponentType<SectionProps>>>,
  key: K,
) => lazy(() => load().then((m) => ({ default: m[key] })));

// Only the active section's code is loaded and mounted. Sections made of tabs load only the
// open tab (sections/MergedSections.tsx).
const merged = (key: keyof typeof import("./sections/MergedSections")) =>
  named(() => import("./sections/MergedSections"), key);
const makeSections = (): Record<string, ComponentType<SectionProps>> => ({
  "site-look": merged("SiteLookSection"),
  technologies: lazy(() => import("./sections/TechnologiesSection")),
  structure: lazy(() => import("./sections/StructureSection")),
  import: lazy(() => import("./sections/ImportSection")),
  users: merged("UsersTeamsSection"),
  permissions: named(() => import("./sections/PeopleSections"), "PermissionsSection"),
  "sign-in": named(() => import("./sections/PeopleSections"), "SignInSection"),
  "requests-review": named(() => import("./sections/GovernanceSections"), "RequestsReviewSection"),
  committee: merged("CommitteeComplianceSection"),
  ai: merged("AiTabsSection"),
  integrations: lazy(() => import("./sections/IntegrationsSection")),
  notifications: merged("NotificationsEmailSection"),
  health: merged("HealthSection"),
  activity: merged("ActivityReportsSection"),
  preferences: lazy(() => import("./sections/PreferencesSection")),
});

const ICONS: Record<string, typeof Blocks> = {
  "site-look": Palette,
  technologies: Blocks,
  structure: LayoutGrid,
  import: Archive,
  users: Users,
  permissions: Scale,
  "sign-in": KeyRound,
  "requests-review": Gavel,
  committee: Landmark,
  ai: Sparkles,
  integrations: Workflow,
  notifications: Mail,
  health: Gauge,
  activity: ChartNoAxesCombined,
  preferences: Bell,
};

function SectionSkeleton() {
  const { tx } = useI18n();
  return (
    <div role="status" className="space-y-4" aria-busy="true" aria-label={tx("Loading section")}>
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-40 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}

const Overview = lazy(() => import("./sections/OverviewSection"));
const FAVORITE_REGISTRY_IDS = MANAGE_SECTIONS.map((section) => section.id);

const GROUP_ICONS: Record<ManageGroupId, typeof Blocks> = {
  site: Palette,
  content: Radar,
  people: Users,
  workflow: Gavel,
  platform: Bot,
};

/** Feature-switch group shown as a "N of M on" status on a landing card. */
const GROUP_FEATURES: Partial<Record<ManageGroupId, string>> = {
  people: "identity",
  workflow: "governance",
  platform: "",
};

function SideNav({
  sections,
  activeId,
  badges,
  favoriteIds,
  onToggleFavorite,
}: {
  sections: ManageSectionDef[];
  activeId: string | undefined;
  badges: Record<string, number>;
  favoriteIds: string[];
  onToggleFavorite: (id: string) => void;
}) {
  const { tl, tx } = useI18n();
  const item = (active: boolean) =>
    `flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 text-sm transition-colors ${
      active
        ? "bg-ss-sidebar-active font-medium text-ss-sidebar-active-foreground"
        : "text-ss-sidebar-foreground hover:bg-ss-sidebar-active/15"
    }`;
  return (
    <nav aria-label={tx("Settings sections")} className="rounded-xl bg-ss-sidebar p-2">
      <Link to="/manage" aria-current={!activeId ? "page" : undefined} className={item(!activeId)}>
        <Home className="size-4 shrink-0" aria-hidden="true" />
        {tx("Settings home")}
      </Link>
      {groupsWithSections(sections).map(({ group, sections: list }) => (
        <div key={group.id} className="mt-3">
          <p className="mb-1 px-2 text-xs font-semibold text-ss-sidebar-muted">{tl(group.title)}</p>
          <ul className="space-y-0.5">
            {list.map((s) => {
              const Icon = ICONS[s.id] ?? Blocks;
              const active = s.id === activeId;
              const pinned = favoriteIds.includes(s.id);
              const n = badges[s.id];
              return (
                <li key={s.id} className="group/nav flex items-center gap-0.5">
                  <Link
                    to="/manage"
                    search={{ section: s.id }}
                    aria-current={active ? "page" : undefined}
                    className={item(active)}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate" title={tl(s.title)}>
                      {tl(s.title)}
                    </span>
                    {!!n && (
                      <span
                        className="rounded-full bg-primary px-1.5 text-xs font-semibold leading-4 text-primary-foreground"
                        aria-label={tx("{n} need attention", { n })}
                      >
                        {n}
                      </span>
                    )}
                  </Link>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className={`shrink-0 text-ss-sidebar-foreground ${pinned ? "" : "opacity-0 focus-visible:opacity-100 group-hover/nav:opacity-100"}`}
                    aria-pressed={pinned}
                    aria-label={tx(pinned ? "Unpin {section}" : "Pin {section}", {
                      section: tl(s.title),
                    })}
                    onClick={() => onToggleFavorite(s.id)}
                  >
                    <Star className={`size-4 ${pinned ? "fill-current" : ""}`} aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Phone/tablet: one dropdown with every section, grouped. */
function MobileNav({
  sections,
  activeId,
  onGo,
}: {
  sections: ManageSectionDef[];
  activeId: string | undefined;
  onGo: (id: string) => void;
}) {
  const { tl, tx } = useI18n();
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{tx("Go to")}</span>
      <select
        value={activeId ?? ""}
        onChange={(e) => onGo(e.target.value)}
        className="h-11 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground"
      >
        <option value="">{tx("Settings home")}</option>
        {groupsWithSections(sections).map(({ group, sections: list }) => (
          <optgroup key={group.id} label={tl(group.title)}>
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {tl(s.title)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function Landing({
  sections,
  statusFor,
  badges,
  showOverview,
  recent,
  favorites,
  hiddenFavorites,
}: {
  sections: ManageSectionDef[];
  statusFor: (g: ManageGroupId, n: number) => string;
  badges: Record<string, number>;
  showOverview: boolean;
  recent: ManageSectionDef[];
  favorites: ManageSectionDef[];
  /** How many stored pins the person cannot open now; never their names. */
  hiddenFavorites: number;
}) {
  const { tl, tx } = useI18n();
  return (
    <div className="space-y-6">
      {/* Same slim row as a section header: title, then the intro behind an info tip. */}
      <header className="flex items-center gap-1.5 border-b border-border pb-3">
        <h1 className="font-display text-base font-semibold text-foreground">{tx("Settings")}</h1>
        <InfoTip text={tx("Everything you can change, grouped. Pick a group or search above.")} />
      </header>
      {/* What needs an admin first (rebuild, 1 Dec 2026), then shortcuts, then the groups. */}
      {showOverview && (
        <section aria-labelledby="needs-attention">
          <h2
            id="needs-attention"
            className="mb-3 font-display text-lg font-semibold text-foreground"
          >
            {tx("Needs attention")}
          </h2>
          <SectionBoundary onRetry={() => window.location.reload()}>
            <Suspense fallback={<SectionSkeleton />}>
              <Overview />
            </Suspense>
          </SectionBoundary>
        </section>
      )}
      {/* Quick access: pinned and recently opened sections side by side, one compact strip. */}
      <div className="grid gap-4 rounded-xl border border-border bg-card p-4 shadow-ss-card md:grid-cols-2">
        <section aria-labelledby="pinned-settings" data-pinned-shortcuts="">
          <h2
            id="pinned-settings"
            className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-card-foreground"
          >
            <Star className="size-3.5" aria-hidden="true" />
            {tx("Pinned shortcuts")}
          </h2>
          {favorites.length ? (
            <ul className="flex flex-wrap gap-2">
              {favorites.map((s) => (
                <li key={s.id}>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/manage" search={{ section: s.id }}>
                      <Star className="size-3.5 fill-current" aria-hidden="true" />
                      {tl(s.title)}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tx("No pinned sections yet. Open a section and choose Pin section.")}
            </p>
          )}
          {hiddenFavorites > 0 && (
            <p data-hidden-pins="" className="mt-2 text-xs text-muted-foreground">
              {tx(
                "{n} pinned sections are hidden because you can't open them right now. They don't count toward the limit and return if your access is restored.",
                { n: hiddenFavorites },
              )}
            </p>
          )}
        </section>
        <section aria-labelledby="recent-settings">
          <h2
            id="recent-settings"
            className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-card-foreground"
          >
            <History className="size-3.5" aria-hidden="true" />
            {tx("Recently opened")}
          </h2>
          {recent.length ? (
            <ul className="flex flex-wrap gap-2">
              {recent.map((s) => (
                <li key={s.id}>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/manage" search={{ section: s.id }}>
                      {tl(s.title)}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{tx("Sections you open appear here.")}</p>
          )}
        </section>
      </div>
      {/* grid-cols-1 lets a card shrink to the phone width; a plain grid grows to fit its longest
          truncated line and scrolled the page sideways (2 Dec 2026). */}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {groupsWithSections(sections).map(({ group, sections: list }) => {
          const Icon = GROUP_ICONS[group.id];
          const attention = list.reduce((n, s) => n + (badges[s.id] ?? 0), 0);
          return (
            <li
              key={group.id}
              className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 text-card-foreground shadow-ss-card"
            >
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold">{tl(group.title)}</h2>
                  <p className="text-sm text-muted-foreground">{tl(group.description)}</p>
                </div>
              </div>
              <p className="mt-3 text-xs font-medium text-foreground">
                {statusFor(group.id, list.length)}
                {attention > 0 && (
                  <span className="ms-2 text-primary">
                    {tx("· {attention} need attention", { attention })}
                  </span>
                )}
              </p>
              <ul className="mt-3 divide-y divide-border border-t border-border">
                {list.map((s) => {
                  const SIcon = ICONS[s.id] ?? Blocks;
                  return (
                    <li key={s.id}>
                      <Link
                        to="/manage"
                        search={{ section: s.id }}
                        className="group flex min-h-11 items-center gap-2.5 rounded-md px-1 text-sm text-foreground hover:bg-accent hover:text-accent-foreground"
                      >
                        <SIcon
                          className="size-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{tl(s.title)}</span>
                          {/* Merged sections list their parts, so former section names stay findable. */}
                          {s.tabs && s.tabs.length > 1 && (
                            <span className="block truncate text-xs text-muted-foreground">
                              {s.tabs.map((t) => tl(t.title)).join(" · ")}
                            </span>
                          )}
                        </span>
                        {!!badges[s.id] && (
                          <span className="rounded-full bg-primary px-1.5 text-xs font-semibold leading-4 text-primary-foreground">
                            {badges[s.id]}
                          </span>
                        )}
                        <ChevronRight
                          className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Settings: landing page with group cards, global settings search, a fixed
 * grouped side navigation (dropdown on phones), breadcrumbs, one lazily loaded
 * section at a time and the shared Save/Discard bar + leave guard.
 */
export function ManageShell({
  sectionRaw,
  tabRaw,
  ind,
  add,
}: {
  sectionRaw?: string | undefined;
  tabRaw?: string | undefined;
  ind?: string | undefined;
  add?: string | undefined;
}) {
  const { tl, tx } = useI18n();
  const { user, isAdmin, canEdit } = useAuth();
  const features = useFeatures();
  const { items, settings } = useRadarStore();
  const navigate = useNavigate();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const style = useSettingsStyle(settings.settingsStyle);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const userId = user?.id ?? "";
  const [favoriteState, setFavoriteState] = useState<{
    accountId: string;
    ids: string[];
    storageFailed: boolean;
  }>({ accountId: "", ids: [], storageFailed: false });
  const [pinLimitNotice, setPinLimitNotice] = useState(false);
  const [sectionModules] = useState(makeSections);
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [anchor, setAnchor] = useState<string | null>(null);

  const access: ManageAccess = useMemo(
    () => ({
      signedIn: !!user,
      isAdmin,
      canEdit,
      allowed: (k: string) => isFeatureAllowed(k, features.flags, features.role),
    }),
    // useFeatures returns fresh convenience closures on every render. Only its permission
    // inputs change visibility; depending on the wrapper loops the recent-history effect.
    [user, isAdmin, canEdit, features.flags, features.role],
  );
  const sections = useMemo(() => visibleSections(access), [access]);
  // Old ids and moved tabs (Settings rebuild, 1 Dec 2026) open their new place.
  const target = useMemo(() => resolveTarget(sectionRaw, tabRaw), [sectionRaw, tabRaw]);
  const placed = target && !("href" in target) ? target : null;
  const section = resolveSection(placed?.section ?? sectionRaw, access);
  const tab = resolveTab(section, placed ? placed.tab : tabRaw);
  const sectionId = section?.id;
  const followsOn = access.allowed("follows");
  // Each old address is rewritten once. The effect used to depend on objects rebuilt every
  // render, so while the old address was still showing it re-ran on each render and every new
  // navigation cancelled the last: on a slow phone, /manage?section=appearance never settled
  // (2 Dec 2026).
  const redirected = useRef("");
  useEffect(() => {
    if (!sectionRaw) {
      redirected.current = "";
      return;
    }
    const from = `${sectionRaw}|${tabRaw ?? ""}`;
    const go = (to: string, run: () => void) => {
      if (redirected.current === `${from}>${to}`) return;
      redirected.current = `${from}>${to}`;
      run();
    };
    // Personal email choices live on the Notifications page whenever it is on.
    if (sectionRaw === "preferences" && followsOn) {
      go("/notifications", () => void navigate({ to: "/notifications", replace: true }));
      return;
    }
    if (target && "href" in target) {
      const href = target.href;
      go(href, () => void navigate({ to: href, replace: true }));
      return;
    }
    // Rewrite an old link to the current address so bookmarks and history stay tidy.
    const movedTab =
      !!target && !("href" in target) && target.tab !== undefined && target.tab !== tabRaw;
    if (sectionId && (sectionId !== sectionRaw || movedTab))
      go(
        `${sectionId}|${tab ?? ""}`,
        () =>
          void navigate({
            to: "/manage",
            search: (prev) => {
              const { tab: _old, ...rest } = prev;
              return { ...rest, section: sectionId, ...(tab ? { tab } : {}) };
            },
            replace: true,
          }),
      );
    // Settled on a current address: a later visit to the same old link redirects again.
    else redirected.current = "";
  }, [sectionRaw, tabRaw, sectionId, tab, target, followsOn, navigate]);
  const favoriteIds = favoriteState.accountId === userId ? favoriteState.ids : [];
  // Authorization and feature visibility are reapplied on every render; stored ids never grant access.
  const favoriteList = favoriteIds.flatMap((id) => {
    const visible = sections.find((candidate) => candidate.id === id);
    return visible ? [visible] : [];
  });
  const favoriteStorageFailed = favoriteState.accountId === userId && favoriteState.storageFailed;
  const visibleIds = sections.map((candidate) => candidate.id);
  const hiddenFavorites = hiddenFavoriteCount(favoriteIds, visibleIds);

  useEffect(() => {
    setPinLimitNotice(false);
    if (!userId) {
      setFavoriteState({ accountId: "", ids: [], storageFailed: false });
      return;
    }
    try {
      setFavoriteState({
        accountId: userId,
        ids: favoriteSections(
          localStorage.getItem(favoriteSettingsKey(userId)),
          FAVORITE_REGISTRY_IDS,
        ),
        storageFailed: false,
      });
    } catch {
      setFavoriteState({ accountId: userId, ids: [], storageFailed: true });
    }
  }, [userId]);

  const pinLimitMessage = tx(
    "You can pin up to {n} sections. Unpin one before adding another; your existing pins were kept.",
    { n: FAVORITE_SETTINGS_LIMIT },
  );
  const onToggleFavorite = (id: string) => {
    if (!userId || !sections.some((candidate) => candidate.id === id)) return;
    const current = favoriteState.accountId === userId ? favoriteState.ids : [];
    if (favoriteLimitReached(current, id, FAVORITE_REGISTRY_IDS, visibleIds)) {
      // Never evict an existing favorite silently; explain the limit and keep all pins.
      setPinLimitNotice(true);
      // Top placement keeps the notice off the sticky Save/Discard bar (bottom, either direction).
      toast(pinLimitMessage, { position: "top-center" });
      return;
    }
    setPinLimitNotice(false);
    const ids = toggleFavoriteSection(current, id, FAVORITE_REGISTRY_IDS, visibleIds);
    let storageFailed = favoriteState.accountId === userId && favoriteState.storageFailed;
    try {
      localStorage.setItem(favoriteSettingsKey(userId), JSON.stringify(ids));
    } catch {
      storageFailed = true;
    }
    // Personal pins intentionally live outside UnsavedContext and never create a site-settings draft.
    setFavoriteState({ accountId: userId, ids, storageFailed });
  };
  const recentSectionId = section?.id;
  useEffect(() => {
    try {
      const previous = recentSections(
        localStorage.getItem(RECENT_SETTINGS_KEY),
        sections.map((s) => s.id),
      );
      const next = recentSectionId ? rememberSection(previous, recentSectionId) : previous;
      setRecent(next);
      if (recentSectionId) localStorage.setItem(RECENT_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      setRecent([]);
    }
  }, [recentSectionId, sections]);
  const group = MANAGE_GROUPS.find((g) => g.id === section?.group);

  // Bring a searched setting into view once its lazily loaded section renders.
  useEffect(() => {
    if (!anchor) return;
    let tries = 0;
    const id = window.setInterval(() => {
      const el = document.getElementById(anchor);
      if (el || ++tries > 40) {
        window.clearInterval(id);
        setAnchor(null);
        // Collapsible cards (Appearance) open themselves when a search lands on them.
        if (el) window.dispatchEvent(new CustomEvent(SETTINGS_ANCHOR_EVENT, { detail: anchor }));
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
        // Any indexed anchor type: focus its heading, else the anchor itself (never scroll twice).
        const target = el?.querySelector<HTMLElement>("h1, h2, h3, h4, legend") ?? el;
        if (target && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target?.focus({ preventScroll: true });
      }
    }, 75);
    return () => window.clearInterval(id);
  }, [anchor, section?.id]);

  // Links into Settings can name a setting with #id (e.g. a feature switch from a section header).
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (section && /^[a-z0-9_-]{1,80}$/i.test(hash)) setAnchor(hash);
  }, [section?.id, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (id: string, nextTab?: string, nextAnchor?: string) => {
    setQuery("");
    if (nextAnchor) setAnchor(nextAnchor);
    void navigate({
      to: "/manage",
      search: id ? { section: id, ...(nextTab ? { tab: nextTab } : {}) } : {},
    });
  };

  const statusFor = (g: ManageGroupId, n: number) => {
    const sectionsText = n === 1 ? tx("{n} section", { n }) : tx("{n} sections", { n });
    if (g === "content") return `${tx("{n} technologies", { n: items.length })} · ${sectionsText}`;
    if (g === "site")
      return `${settings.logo ? tx("Custom logo") : tx("Default logo")} · ${tx(
        "Settings style: {v}",
        {
          v: tl(SETTINGS_STYLES.find((s) => s.id === style)?.name ?? "Classic Neutral"),
        },
      )}`;
    if (g === "platform")
      return `${settings.requireAdminMfa ? tx("Admin MFA required") : tx("Admin MFA optional")} · ${sectionsText}`;
    const fg = GROUP_FEATURES[g];
    if (fg === undefined || !isAdmin) return sectionsText;
    const list = FEATURES.filter((f) => (fg ? f.group === fg : true));
    const on = list.filter((f) => featureState(f.key, features.flags).enabled).length;
    const count = tx("{on} of {total} services on", { on, total: list.length });
    return `${count} · ${sectionsText}`;
  };

  // Count badges only from data already loaded on this page.
  const badges = useMemo(() => {
    const today = new Date();
    const attention = items.filter((i) =>
      indicatorKinds(computeIndicators(i, today)).some(
        (k) => k === "review-overdue" || k === "security-blocked",
      ),
    ).length;
    return { technologies: attention } as Record<string, number>;
  }, [items]);

  // "/" focuses the settings search while on /manage (the header skips it here).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        e.key !== "/" ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (t instanceof HTMLElement && (t.closest("input, textarea, select") || t.isContentEditable))
      )
        return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- Unsaved changes registry -------------------------------------------
  const forms = useRef(new Map<string, UnsavedForm>());
  const [, bump] = useState(0);
  const register = useCallback((id: string, form: UnsavedForm | null) => {
    if (form) forms.current.set(id, form);
    else forms.current.delete(id);
    bump((n) => n + 1);
  }, []);
  const registry = useMemo(() => ({ register }), [register]);
  const dirtyForms = [...forms.current.values()].filter((f) => f.dirty);
  const anyDirty = dirtyForms.length > 0;
  // Forms with their own reason/approval path are guarded but never saved by the shared bar.
  const barForms = dirtyForms.filter((f) => !f.guardOnly);
  const busy = saving || dirtyForms.some((f) => f.busy);
  const dirtyRef = useRef(false);
  dirtyRef.current = anyDirty;

  const controls = saveControlsState(forms.current.values());
  const saveAll = async () => {
    if (saving) return false;
    setSaving(true);
    try {
      const result = await saveForms(
        barForms.map((f) => ({
          label:
            f.label === "site-look"
              ? tl(section?.title ?? "Appearance")
              : f.label === "navigation"
                ? tx("Navigation")
                : tl(f.label ?? section?.title ?? "Settings"),
          save: f.save,
        })),
      );
      const message = [
        result.saved.length ? tx("Saved: {v}.", { v: result.saved.join(", ") }) : "",
        result.failed.length
          ? tx("Not saved: {v}. Your unsaved changes are still here.", {
              v: result.failed.join(", "),
            })
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      setSaveResult(message);
      if (result.failed.length) toast.error(message);
      else toast.success(message || tx("Saved"));
      return result.failed.length === 0;
    } finally {
      setSaving(false);
    }
  };
  const discardWithToast = () => {
    discardAll();
    toast(tx("Changes discarded."));
  };
  const discardAll = () => {
    for (const f of forms.current.values()) f.discard();
  };

  useBlocker({
    shouldBlockFn: async ({ current, next }) => {
      if (!dirtyRef.current) return false;
      // A tab change in the same section still unmounts the dirty form.
      if (keepsFormsMounted(current, next)) return false;
      const leave = await confirm(
        tx("You have unsaved changes in this section. Leave without saving them?"),
        {
          title: tx("Unsaved changes"),
          confirmLabel: tx("Leave without saving"),
          reversible: true,
        },
      );
      if (leave) discardAll();
      return !leave;
    },
    enableBeforeUnload: () => dirtyRef.current,
  });

  // Each tab is a history entry, so Back returns to the previous tab instead of leaving Settings
  // (review, 3 Dec 2026). Unsaved forms are still guarded by the blocker above.
  const onTab = (next: string) =>
    void navigate({
      to: "/manage",
      search: (prev) => ({ ...prev, ...(section ? { section: section.id } : {}), tab: next }),
    });

  const Active = section ? sectionModules[section.id] : undefined;

  return (
    <UnsavedContext.Provider value={registry}>
      {confirmationDialog}
      <div data-settings-style={style} className="min-h-[calc(100vh-4rem)]">
        <div
          id="settings-top"
          className={`mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8 ${barForms.length ? "pb-40" : ""}`}
        >
          <div className="lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-8">
            <aside className="hidden print:hidden lg:block">
              <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pb-6">
                <SideNav
                  sections={sections}
                  activeId={section?.id}
                  badges={badges}
                  favoriteIds={favoriteIds}
                  onToggleFavorite={onToggleFavorite}
                />
              </div>
            </aside>

            <div className="min-w-0">
              <div className="mb-5 space-y-3 print:hidden">
                <SettingsSearch
                  sections={sections}
                  query={query}
                  setQuery={setQuery}
                  inputRef={searchRef}
                  onGo={go}
                />
                <div className="lg:hidden">
                  <MobileNav sections={sections} activeId={section?.id} onGo={(id) => go(id)} />
                </div>
                {pinLimitNotice && (
                  <p role="status" data-pin-limit="" className="text-xs text-muted-foreground">
                    {pinLimitMessage}
                  </p>
                )}
                {favoriteStorageFailed && (
                  <p role="status" className="text-xs text-muted-foreground">
                    {tx(
                      "Browser storage is unavailable. Pins will last only while this page stays open.",
                    )}
                  </p>
                )}
              </div>

              {!user ? (
                <p className="text-sm text-muted-foreground">{tx("Loading your settings…")}</p>
              ) : !section ? (
                <Landing
                  sections={sections}
                  statusFor={statusFor}
                  badges={badges}
                  showOverview={isAdmin}
                  recent={recent.flatMap((id) => sections.filter((s) => s.id === id))}
                  favorites={favoriteList}
                  hiddenFavorites={hiddenFavorites}
                />
              ) : (
                <>
                  {/* One slim row (owner choice, 30 Nov 2026): the trail ends in the section's h1, the
                      description sits behind an info tip, and pinning stays on the right. */}
                  <header className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 print:hidden">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <nav aria-label={tx("Breadcrumb")} className="text-sm text-muted-foreground">
                        <ol className="flex flex-wrap items-center gap-1.5">
                          <li>
                            <Link
                              to="/manage"
                              className="-my-1 inline-flex min-h-6 items-center hover:text-foreground hover:underline"
                            >
                              {tx("Settings")}
                            </Link>
                          </li>
                          {group && (
                            <>
                              <li aria-hidden="true">›</li>
                              <li>{tl(group.title)}</li>
                            </>
                          )}
                          <li aria-hidden="true">›</li>
                        </ol>
                      </nav>
                      <h1 className="font-display text-base font-semibold text-foreground [overflow-wrap:anywhere]">
                        {tl(section.title)}
                      </h1>
                      <InfoTip text={tl(section.description)} />
                      {isAdmin && <FeatureStatusChip featureKey={sectionFeature(section, tab)} />}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-pressed={favoriteIds.includes(section.id)}
                        onClick={() => onToggleFavorite(section.id)}
                      >
                        <Star
                          className={`size-4 ${favoriteIds.includes(section.id) ? "fill-current" : ""}`}
                          aria-hidden="true"
                        />
                        {tx(favoriteIds.includes(section.id) ? "Unpin section" : "Pin section")}
                      </Button>
                      {controls.dirty && (
                        <span
                          role="status"
                          className="rounded-md border border-border px-2 py-1 text-xs text-muted-foreground"
                        >
                          {tx("Unsaved changes")}
                        </span>
                      )}
                    </div>
                  </header>
                  <div id="manage-section" role="region" aria-label={tl(section.title)}>
                    <SectionBoundary key={section.id} onRetry={() => window.location.reload()}>
                      <Suspense fallback={<SectionSkeleton />}>
                        {Active && (
                          <Active
                            key={section.id}
                            tab={tab}
                            tabs={section.tabs}
                            onTab={onTab}
                            params={{ ind, add }}
                          />
                        )}
                      </Suspense>
                    </SectionBoundary>
                  </div>
                  <Button
                    variant="ghost"
                    className="mt-6 lg:hidden"
                    onClick={() =>
                      document.getElementById("settings-top")?.scrollIntoView({
                        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                          ? "instant"
                          : "smooth",
                      })
                    }
                  >
                    <ArrowUp className="size-4" /> {tx("Back to top")}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {saveResult}
      </p>
      {barForms.length > 0 && (
        <div
          role="region"
          aria-label={tx("Unsaved changes")}
          className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-primary bg-card/95 shadow-[0_-8px_24px_-12px_var(--primary)] backdrop-blur print:hidden"
        >
          {/* End padding keeps Save clear of the floating assistant button. */}
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 py-3 ps-4 pe-28 sm:ps-6 sm:pe-32">
            <span
              className="flex w-full min-w-0 items-center gap-2 text-sm font-semibold text-foreground sm:w-auto sm:flex-1"
              role="status"
            >
              <span aria-hidden className="size-2 rounded-full bg-primary" />
              {tx("You have unsaved changes")}
            </span>
            <Button variant="outline" type="button" disabled={busy} onClick={discardWithToast}>
              <Undo2 className="size-4" /> {tx("Discard")}
            </Button>
            <Button type="button" disabled={busy} onClick={() => void saveAll()}>
              <Save className="size-4" /> {tx("Save")}
            </Button>
          </div>
        </div>
      )}
    </UnsavedContext.Provider>
  );
}
