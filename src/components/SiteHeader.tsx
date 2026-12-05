import { SiteBrandLogo } from "@/components/SiteBrandLogo";
import { useEffect, useRef, useState } from "react";
import { showsNotificationsEntry } from "@/lib/manage-sections";
import { useMyServiceLevels } from "@/lib/perm-services";
import { isPathDenied } from "@/lib/perm-matrix";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  ExternalLink,
  HelpCircle,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Palette,
  Search,
  Settings,
  Sun,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { useRadarSearch } from "@/lib/radar-search";
import { useAuth } from "@/lib/auth";
import { NotificationBell } from "@/components/NotificationBell";
import { useProposalCounts } from "@/hooks/useProposalCounts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { isGuestEntryEnabled } from "@/lib/guest-access";
import { IntroVideo } from "@/components/IntroVideo";
import { AboutAppDialog } from "@/components/AboutAppDialog";
import { WhatsNewDialog } from "@/components/WhatsNewDialog";
import { WHATS_NEW_SEEN_KEY, hasUnseen, visibleEntries } from "@/lib/whats-new";
import { roleOf, visibleMenu, type MenuEntry } from "@/lib/nav-menu";
import { navMeta, initialsOf } from "@/lib/nav-meta";
import { manageLink } from "@/lib/manage-navigation";
import { CommandPalette } from "./CommandPalette";
import { FeatureGate, useFeatures } from "@/lib/feature-provider";
import { useCommitteeLink } from "@/hooks/useCommitteeLink";
import { useSecurityLink } from "@/hooks/useSecurityLink";
import { useMonitoringLink } from "@/hooks/useMonitoringLink";
import { useTheme } from "@/lib/theme";
import { TOUR_REPLAY_EVENT } from "@/lib/radar-tour";
import { useGuestEntryListener, useHeaderScrolled, useSlashSearchFocus } from "./site-header-hooks";
import { HeaderHelpItems } from "./SiteHeaderHelp";
import { HeaderSearchField } from "./SiteHeaderSearch";
import { HeaderAccountMenu } from "./SiteHeaderAccountMenu";

const GUEST_KEY = "radar-guest-entry";
type NavItem = { to: string; label: string };

export function SiteHeader() {
  const { theme, toggle } = useTheme();
  const { t, tx, tl } = useI18n();
  const [videoOpen, setVideoOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  // Per-browser "seen" marker (convenience only); read after mount so server and client agree.
  const [seenWhatsNew, setSeenWhatsNew] = useState<string | null>("pending");
  useEffect(() => {
    try {
      setSeenWhatsNew(localStorage.getItem(WHATS_NEW_SEEN_KEY));
    } catch {
      setSeenWhatsNew(null);
    }
  }, []);
  const [finderOpen, setFinderOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { settings } = useRadarStore();
  const { user, signOut, isAdmin, hasRole, canEdit, loading } = useAuth();
  const committeeLink = useCommitteeLink(!!user && !loading);
  const securityLink = useSecurityLink(!!user && !loading);
  const monitoringLink = useMonitoringLink(!!user && !loading);
  const { pathname } = useLocation();
  const features = useFeatures();
  const navigate = useNavigate();
  const { query, setQuery } = useRadarSearch();
  const proposals = useProposalCounts();
  const [guestEntered, setGuestEntered] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const aboutReturnFocus = useRef<HTMLElement | null>(null);

  useGuestEntryListener(GUEST_KEY, setGuestEntered);
  useHeaderScrolled(setScrolled);
  useSlashSearchFocus(searchRef);

  const loginScreen =
    pathname === "/auth" ||
    (pathname === "/" &&
      !user &&
      (!guestEntered || !isGuestEntryEnabled(settings.guestEntryEnabled)));
  const serviceLevels = useMyServiceLevels();
  const title = (settings.title || t("appName")).trim() || t("appName");
  if (loginScreen) return null;

  const rawManage = manageLink({ signedIn: !!user, canEdit, loading, isAdmin });
  const manageEntry = rawManage ? { ...rawManage, label: tl(rawManage.label) } : null;
  const role = roleOf({ signedIn: !!user && !loading, isAdmin, canEdit });
  // Render-time shaping (stored menus untouched): the committee lives in its own GovCom button, and
  // a group holding a single page (Requests) is a direct link instead of a one-item submenu.
  const menu = visibleMenu(settings.navMenu, role, false, features.flags, (p) =>
    isPathDenied(p, serviceLevels),
  )
    .map((e) =>
      e.kind === "group" && committeeLink
        ? { ...e, children: (e.children ?? []).filter((c) => c.to !== "/manage/committee") }
        : e,
    )
    .flatMap((e): MenuEntry[] => {
      if (e.kind !== "group") return e.to === "/manage/committee" && committeeLink ? [] : [e];
      const kids = e.children ?? [];
      if (!kids.length) return [];
      const only = kids[0];
      return kids.length === 1 && only?.kind === "page"
        ? [{ ...only, id: e.id, labelEn: e.labelEn }]
        : [e];
    });
  const label = (e: MenuEntry) => e.labelEn;
  const pageLinks = (entries: MenuEntry[]): NavItem[] =>
    entries.flatMap((e) =>
      e.kind === "page" && e.to
        ? [{ to: e.to, label: label(e) }]
        : e.kind === "group"
          ? pageLinks(e.children ?? [])
          : [],
    );
  const helpPage = hasRole && features.pathAllowed("/manage/help");
  const apiDocs = features.pathAllowed("/api-docs");
  const booklet = features.allowed("help_booklet");
  const video = features.allowed("intro_video");
  const utilities: NavItem[] = [
    ...(helpPage ? [{ to: "/manage/help", label: tx("Help") }] : []),
    ...(apiDocs ? [{ to: "/api-docs", label: tx("API docs") }] : []),
  ];
  const extraLinks = [
    committeeLink,
    !isAdmin ? securityLink : null,
    !isAdmin ? monitoringLink : null,
  ].filter((x): x is NavItem => !!x);
  // Admins reach Settings from the gear button and account menu; editors keep a visible link.
  const navManage = manageEntry && !isAdmin ? manageEntry : null;
  const active = (to: string) =>
    to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(to + "/");
  const userName =
    (user?.user_metadata?.["full_name"] as string | undefined) ||
    (user?.user_metadata?.["name"] as string | undefined) ||
    "";
  const initials = initialsOf(userName, user?.email);
  const requestBadge = canEdit ? proposals.mine + proposals.overdue : 0;

  const badge = (to: string) =>
    to === "/requests" && requestBadge > 0 ? (
      <span
        title={tx("{mine} waiting for my review · {overdue} overdue", {
          mine: proposals.mine,
          overdue: proposals.overdue,
        })}
        className="site-nav-count rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground"
      >
        {requestBadge}
      </span>
    ) : null;

  const navLink = (item: NavItem & { title?: string; activeAlso?: string[] }) => {
    const Icon = navMeta(item.to).icon;
    const on = active(item.to) || (item.activeAlso ?? []).some(active);
    return (
      <Link
        key={item.to}
        to={item.to as "/"}
        title={item.title}
        onClick={() => setMobileOpen(false)}
        aria-current={on ? "page" : undefined}
        data-status={on ? "active" : undefined}
        className="radar-nav-control site-nav-link flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-sm font-medium xl:px-3"
      >
        {/* Icons wait for 2xl: at 1280 px a full editor menu plus the brand left no room. */}
        <Icon className="hidden size-4 shrink-0 opacity-80 2xl:block" aria-hidden />
        {item.label}
        {badge(item.to)}
      </Link>
    );
  };
  const externalLink = (e: MenuEntry) => (
    <a
      key={e.id}
      href={e.url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => setMobileOpen(false)}
      className="radar-nav-control site-nav-link flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-sm font-medium xl:px-3"
    >
      {label(e)}
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );
  const leaf = (e: MenuEntry) =>
    e.kind === "external" ? externalLink(e) : navLink({ to: e.to ?? "/", label: label(e) });

  /** Icon + name + one-line description; used in the mega-menu and the mobile sheet. */
  const richItem = (e: MenuEntry, inMenu: boolean) => {
    const meta = navMeta(e.to, e.kind === "external");
    const Icon = meta.icon;
    const isActive = e.kind === "page" && active(e.to ?? "");
    const content = (
      <>
        <span
          aria-hidden
          className={`grid size-9 shrink-0 place-items-center rounded-lg border ${
            isActive
              ? "border-primary/50 bg-primary/15 text-primary"
              : "border-border bg-muted/50 text-muted-foreground"
          }`}
        >
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
            {label(e)}
            {e.kind === "external" && <ExternalLink className="size-3" aria-hidden />}
            {e.to && badge(e.to)}
          </span>
          {meta.description && (
            <span className="block text-xs leading-snug text-muted-foreground">
              {meta.description}
            </span>
          )}
        </span>
      </>
    );
    const cls = `flex min-h-11 w-full items-start gap-3 rounded-lg p-2 text-start ${
      inMenu ? "" : "hover:bg-muted/60"
    } ${isActive ? "bg-primary/5" : ""}`;
    const link =
      e.kind === "external" ? (
        <a
          href={e.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cls}
          onClick={() => setMobileOpen(false)}
        >
          {content}
        </a>
      ) : (
        <Link
          to={(e.to ?? "/") as "/"}
          className={cls}
          aria-current={isActive ? "page" : undefined}
          onClick={() => setMobileOpen(false)}
        >
          {content}
        </Link>
      );
    return inMenu ? (
      <DropdownMenuItem key={e.id} asChild className="cursor-pointer p-0 focus:bg-muted/70">
        {link}
      </DropdownMenuItem>
    ) : (
      <div key={e.id}>{link}</div>
    );
  };

  const megaMenu = (group: MenuEntry) => {
    const kids = group.children ?? [];
    const groupActive = kids.some((c) => c.kind === "page" && active(c.to ?? ""));
    return (
      <DropdownMenu key={group.id}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="radar-nav-control site-nav-link flex h-9 items-center gap-1 whitespace-nowrap rounded-full px-2 text-sm font-medium xl:px-3"
            data-status={groupActive ? "active" : undefined}
          >
            <LayoutGrid className="hidden size-4 shrink-0 opacity-80 2xl:block" aria-hidden />
            {label(group)}
            {kids.some((c) => c.to === "/requests") && badge("/requests")}
            <ChevronDown className="size-3.5 opacity-70" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          sideOffset={8}
          className={`p-2 ${kids.length > 3 ? "grid w-[34rem] grid-cols-2 gap-1" : "w-80"}`}
        >
          {kids.map((c) => richItem(c, true))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const helpItems = (inMenu: boolean) => (
    <HeaderHelpItems
      inMenu={inMenu}
      closeMobile={() => setMobileOpen(false)}
      onWhatsNew={() => {
        setMobileOpen(false);
        setWhatsNewOpen(true);
        const latest = visibleEntries(isAdmin)[0]?.id ?? null;
        setSeenWhatsNew(latest);
        try {
          if (latest) localStorage.setItem(WHATS_NEW_SEEN_KEY, latest);
        } catch {
          /* optional marker */
        }
      }}
      whatsNewUnseen={seenWhatsNew !== "pending" && hasUnseen(seenWhatsNew, isAdmin)}
      onAbout={() => {
        aboutReturnFocus.current = document.querySelector<HTMLElement>(
          inMenu ? "button[data-help-trigger]" : "button[data-nav-trigger]",
        );
        setMobileOpen(false);
        setAboutOpen(true);
      }}
      tour={features.allowed("first_visit_tour")}
      onTour={() => {
        setMobileOpen(false);
        if (pathname === "/") window.dispatchEvent(new Event(TOUR_REPLAY_EVENT));
        else {
          try {
            sessionStorage.setItem(TOUR_REPLAY_EVENT, "1");
          } catch {
            /* optional replay persistence */
          }
          void navigate({ to: "/" });
        }
      }}
      video={video}
      onVideo={() => {
        setMobileOpen(false);
        setVideoOpen(true);
      }}
      booklet={booklet}
      apiDocs={apiDocs}
      helpPage={helpPage}
    />
  );
  const hasHelp = true; // About remains available alongside optional Help services.

  // Logo and the title/tagline column share one height so the two stay in proportion.
  const brandHeight = scrolled ? "h-10 sm:h-[54px]" : "h-10 min-[400px]:h-11 sm:h-[68px]";
  // On phones the title column may grow to two clamped lines instead of being cut off by the
  // fixed logo height; from sm up it keeps the fixed height and a one-line ellipsis.
  const brandMinHeight = scrolled
    ? "min-h-10 sm:min-h-[54px]"
    : "min-h-10 min-[400px]:min-h-11 sm:min-h-[68px]";
  const titleColumnHeight = scrolled ? "sm:h-[44px]" : "sm:h-[54px]";

  const brand = (compact = false) => (
    <Link
      to="/"
      onClick={() => setMobileOpen(false)}
      className={
        compact
          ? "flex w-full min-w-0 flex-col items-start gap-3"
          : `flex min-w-0 items-center gap-2 sm:gap-6 ${brandMinHeight}`
      }
    >
      <SiteBrandLogo
        src={settings.logo}
        compactOnSmall={!compact}
        className={
          compact
            ? "brand-logo-motion h-[50px] w-auto max-w-[145px] shrink-0 object-contain"
            : `brand-logo-motion w-auto max-w-[64px] shrink-0 object-contain min-[400px]:max-w-[96px] transition-[height] duration-200 sm:max-w-[204px] ${brandHeight}`
        }
      />
      <span
        className={
          compact
            ? "flex min-w-0 flex-col items-start gap-2"
            : `flex min-w-0 flex-col justify-center overflow-hidden xl:max-w-48 2xl:max-w-80 ${titleColumnHeight}`
        }
      >
        <span
          title={compact ? undefined : title}
          className={
            compact
              ? "brand-title-motion min-w-0 break-words font-brand text-2xl font-semibold"
              : `brand-title-motion min-w-0 shrink-0 break-words font-brand font-semibold transition-[font-size] duration-200 max-sm:line-clamp-2 max-sm:text-base leading-tight sm:truncate ${
                  scrolled ? "sm:text-2xl" : "sm:text-[27px]"
                }`
          }
        >
          {title}
        </span>
        {!compact && !scrolled && (
          <span
            dir="ltr"
            className="site-header-tagline hidden max-w-full truncate text-start text-xs leading-tight text-muted-foreground min-[400px]:block sm:text-xs"
          >
            {tx("EA Tools built by EA, for EA")}
          </span>
        )}
      </span>
    </Link>
  );

  const searchField = (mobile = false) => (
    <HeaderSearchField
      mobile={mobile}
      inputRef={mobile ? undefined : searchRef}
      query={query}
      setQuery={setQuery}
      onSubmit={() => {
        setMobileOpen(false);
        if (pathname !== "/") void navigate({ to: "/" });
      }}
      onOpenFinder={() => setFinderOpen(true)}
    />
  );

  const accountMenu = (
    <HeaderAccountMenu
      user={user}
      userName={userName}
      initials={initials}
      isAdmin={isAdmin}
      notifications={showsNotificationsEntry(!!user, features.allowed)}
      manageEntry={manageEntry}
      signOut={signOut}
    />
  );

  return (
    <TooltipProvider delayDuration={300}>
      <header
        data-scrolled={scrolled ? "true" : undefined}
        className="site-header sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-xl print:hidden"
      >
        <AboutAppDialog
          open={aboutOpen}
          onOpenChange={setAboutOpen}
          settings={settings}
          returnFocus={() => aboutReturnFocus.current?.focus()}
        />
        {video && <IntroVideo open={videoOpen} onOpenChange={setVideoOpen} />}
        <WhatsNewDialog
          open={whatsNewOpen}
          onOpenChange={setWhatsNewOpen}
          entries={visibleEntries(isAdmin)}
        />
        <div
          className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 px-3 transition-[height] sm:gap-2 duration-200 sm:flex sm:px-5 ${
            scrolled ? "h-16 sm:h-[58px]" : "h-16 sm:h-[74px]"
          }`}
        >
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0 lg:hidden"
                aria-label={tx("Open navigation")}
                data-nav-trigger
              >
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent
              side={"left"}
              className="w-[88vw] max-w-sm overflow-y-auto"
              aria-describedby="mobile-nav-description"
            >
              {/* The shared close button sits at the physical right edge in both directions. */}
              <SheetTitle className="pr-10">{brand(true)}</SheetTitle>
              <SheetDescription id="mobile-nav-description" className="sr-only">
                {tx("Main navigation")}
              </SheetDescription>
              <FeatureGate feature="search_palette">
                <div className="mt-4">{searchField(true)}</div>
              </FeatureGate>
              <nav aria-label={tx("Mobile navigation")} className="mt-4 space-y-4">
                {menu.some((e) => e.kind !== "group") && (
                  <section>
                    <h2 className="mb-1 px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {tx("Menu")}
                    </h2>
                    {menu.filter((e) => e.kind !== "group").map((e) => richItem(e, false))}
                  </section>
                )}
                {menu
                  .filter((e) => e.kind === "group")
                  .map((group) => (
                    <section key={group.id}>
                      <h2 className="mb-1 px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        {label(group)}
                      </h2>
                      {(group.children ?? []).map((c) => richItem(c, false))}
                    </section>
                  ))}
                {(manageEntry || extraLinks.length > 0) && (
                  <section>
                    <h2 className="mb-1 px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {tx("Workspace")}
                    </h2>
                    {[...(manageEntry ? [manageEntry] : []), ...extraLinks].map((item) =>
                      richItem(
                        {
                          id: item.to,
                          kind: "page",
                          to: item.to,
                          labelEn: item.label,
                          roles: [],
                        },
                        false,
                      ),
                    )}
                  </section>
                )}
                {hasHelp && (
                  <section>
                    <h2 className="mb-1 px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {tx("Help")}
                    </h2>
                    {helpItems(false)}
                  </section>
                )}
                <section className="flex flex-col items-stretch gap-1 border-t border-border pt-3">
                  {isAdmin && (
                    <Button asChild variant="ghost" className="min-h-11 justify-start">
                      <Link
                        to="/manage"
                        search={{ section: "site-look", tab: "look" }}
                        onClick={() => setMobileOpen(false)}
                      >
                        <Palette /> {tx("Appearance")}
                      </Link>
                    </Button>
                  )}
                  {user ? (
                    <Button
                      variant="ghost"
                      className="min-h-11 justify-start text-destructive"
                      onClick={() => {
                        setMobileOpen(false);
                        void signOut();
                      }}
                    >
                      <LogOut />
                      {tx("Sign out")}
                    </Button>
                  ) : (
                    <Button asChild variant="ghost" className="min-h-11 justify-start">
                      <Link to="/auth" onClick={() => setMobileOpen(false)}>
                        <LogIn />
                        {tx("Sign in")}
                      </Link>
                    </Button>
                  )}
                </section>
              </nav>
            </SheetContent>
          </Sheet>

          <div className="min-w-0 shrink sm:max-w-[58%] sm:shrink-0 lg:max-w-[34%] lg:shrink xl:max-w-[38%] xl:shrink-0">
            {brand()}
          </div>

          <span aria-hidden className="mx-1 hidden h-8 w-px shrink-0 bg-border lg:block xl:mx-2" />
          <nav
            aria-label={tx("Main navigation")}
            className="hidden shrink-0 items-center gap-0.5 lg:flex"
          >
            {menu.map((e) => (e.kind === "group" ? megaMenu(e) : leaf(e)))}
            {committeeLink &&
              navLink({ ...committeeLink, activeAlso: ["/manage/committee", "/decisions"] })}
            {navManage && navLink(navManage)}
            {extraLinks.filter((x) => x !== committeeLink).map(navLink)}
          </nav>

          <div className="ms-auto flex min-w-0 shrink items-center gap-0.5 sm:gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="rounded-full"
                  aria-label={
                    theme === "dark" ? tx("Turn off night mode") : tx("Turn on night mode")
                  }
                  aria-pressed={theme === "dark"}
                  onClick={toggle}
                >
                  {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {theme === "dark" ? tx("Turn off night mode") : tx("Turn on night mode")}
              </TooltipContent>
            </Tooltip>
            <FeatureGate feature="search_palette">
              <div className="hidden min-w-0 shrink md:flex md:w-60 lg:hidden xl:flex">
                {searchField()}
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                className="rounded-full md:hidden lg:inline-flex xl:hidden"
                aria-label={tx("Open quick finder")}
                onClick={() => setFinderOpen(true)}
              >
                <Search />
              </Button>
              <CommandPalette
                open={finderOpen}
                onOpenChange={setFinderOpen}
                returnFocus={() => searchRef.current?.focus()}
                destinations={[
                  ...pageLinks(menu),
                  ...utilities,
                  ...(manageEntry ? [manageEntry] : []),
                ]}
              />
            </FeatureGate>
            <FeatureGate feature="follows">
              <NotificationBell />
            </FeatureGate>
            {hasHelp && (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="hidden rounded-full sm:inline-flex"
                        aria-label={tx("Help")}
                        data-help-trigger
                      >
                        <HelpCircle />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>{tx("Help")}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuLabel>{tx("Help")}</DropdownMenuLabel>
                  {helpItems(true)}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {isAdmin && manageEntry && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-sm"
                    className="hidden rounded-full sm:inline-flex"
                    data-status={active("/manage") ? "active" : undefined}
                  >
                    <Link to={manageEntry.to} aria-label={manageEntry.label}>
                      <Settings />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{manageEntry.label}</TooltipContent>
              </Tooltip>
            )}
            {accountMenu}
          </div>
        </div>
      </header>
    </TooltipProvider>
  );
}
