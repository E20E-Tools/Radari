import {
  FONT_BOOT_SCRIPT,
  FONT_CACHE_KEY,
  cachedFamilies,
  loadFonts,
  neededFonts,
} from "@/lib/theme-fonts";
import { useI18n } from "@/lib/i18n";
import { KeyboardShortcuts } from "@/components/KeyboardShortcuts";
import { TableStackLabels } from "@/components/TableStackLabels";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RadarUpdatesStrip } from "@/components/RadarUpdatesStrip";
import {
  Outlet,
  useLocation,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { lazy, Suspense, useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import hubCss from "../styles/hub-workspace.css?url";
import { installGlobalErrorReporting, reportClientError } from "../lib/client-error-reporting";
import { I18nProvider } from "../lib/i18n-provider";
import { ThemeProvider, RadarColorTheme } from "../lib/theme-provider";
import { RadarStoreProvider } from "../lib/radar-store-provider";
import { SiteHeader } from "../components/SiteHeader";
import { FooterAttribution } from "../components/FooterAttribution";
import { AuthProvider } from "../lib/auth-provider";
import { useAuth } from "../lib/auth";
import { RadarSearchProvider } from "../lib/radar-search-provider";
import { FollowWatcher } from "../components/Follows";
import { Toaster } from "../components/ui/sonner";
import { NewVersionBanner } from "../components/NewVersionBanner";
import { DesignBackground } from "../components/design/DesignBackground";
import { PRE_PAINT_SCRIPT } from "../lib/design-theme";
import { STREAMS_POLYFILL_SCRIPT } from "../lib/streams-polyfill";
import { FeatureProvider, FeatureGate, FeatureRouteBoundary } from "@/lib/feature-provider";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportClientError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

// Archy (launcher + chat) loads after the page, not in the first download every page shares.
const AssistantChat = lazy(() =>
  import("@/components/AssistantChat").then((m) => ({ default: m.AssistantChat })),
);

/** AI is for signed-in accounts only, so guests never download the assistant's code (~40 KB). */
function SignedInAssistant() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <Suspense fallback={null}>
      <AssistantChat />
    </Suspense>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "E20E Tools - Technology Radar" },
      {
        name: "description",
        content: "Interactive technology radar for products, platforms and tools.",
      },
      { property: "og:title", content: "E20E Tools - Technology Radar" },
      {
        property: "og:description",
        content: "Interactive technology radar for products, platforms and tools.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "stylesheet", href: hubCss },
      // Fonts are added by FONT_BOOT_SCRIPT (saved theme, or the default theme on a first visit).
      { rel: "icon", type: "image/png", sizes: "64x64", href: "/favicon.png" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
      { rel: "apple-touch-icon", type: "image/png", href: "/apple-touch-icon.png" },
      // Lets people add the radar to their phone's home screen (no offline cache, no service worker).
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
    // Streams polyfill must run before module scripts (older browsers crash
    // in the server-function transport without it); then the pre-paint theme.
    // The router re-inserts these inline scripts on later head renders, so each must be safe to
    // run more than once in a page load (polyfill checks first, pre-paint and font boot guard).
    scripts: [
      { children: STREAMS_POLYFILL_SCRIPT },
      { children: PRE_PAINT_SCRIPT },
      { children: FONT_BOOT_SCRIPT },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/**
 * Loads only the font families the active theme uses, once the browser is idle (never blocks
 * first paint), and adds more when the theme changes (Appearance previews, personal themes).
 */
function DeferredFonts() {
  useEffect(() => {
    const add = () => {
      const root = document.documentElement;
      // Wait for the saved theme: before it applies, the tokens name the default theme's fonts,
      // which the head script already loaded for a first visit and a return visit does not need.
      if (root.dataset["themeReady"] === undefined) return;
      const css = getComputedStyle(root);
      const all = neededFonts(
        // The resolved tokens, so a theme without its own display font still loads the default one.
        [css.getPropertyValue("--font-sans"), css.getPropertyValue("--font-display")],
        root.dataset["designTheme"] && MONO_THEMES.has(root.dataset["designTheme"])
          ? ["JetBrains Mono"]
          : [],
      );
      try {
        localStorage.setItem(FONT_CACHE_KEY, cachedFamilies(all.join(",")).join(","));
      } catch {
        // Storage blocked: fonts still load below, just not early next time.
      }
      // loadFonts skips families already linked (the head links and the boot script's).
      loadFonts(all);
    };
    const idle = (window as { requestIdleCallback?: unknown }).requestIdleCallback as
      ((cb: () => void, opts?: { timeout: number }) => number) | undefined;
    let t: ReturnType<typeof setTimeout> | undefined;
    if (typeof idle === "function") idle.call(window, add, { timeout: 3000 });
    else t = setTimeout(add, 1500);
    const watch = new MutationObserver(() => add());
    watch.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [
        "data-theme-ready",
        "data-font-theme",
        "data-design-theme",
        "data-color-theme",
      ],
    });
    return () => {
      if (t) clearTimeout(t);
      watch.disconnect();
    };
  }, []);
  return null;
}

/** Design themes that set numbers and labels in JetBrains Mono. */
const MONO_THEMES = new Set(["mission", "tobe", "doppler", "circuit"]);

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const embed = useLocation().pathname === "/embed";
  useEffect(() => installGlobalErrorReporting(), []);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <AuthProvider>
            <RadarSearchProvider>
              <RadarStoreProvider>
                <FeatureProvider>
                  <RadarColorTheme />
                  <FeatureGate feature="follows">
                    <FollowWatcher />
                  </FeatureGate>
                  <Toaster position="bottom-left" />
                  {!embed && <NewVersionBanner />}
                  {!embed && (
                    <FeatureGate feature="ai_assistant">
                      <div className="print:hidden">
                        <SignedInAssistant />
                      </div>
                    </FeatureGate>
                  )}

                  {!embed && <DeferredFonts />}
                  {!embed && <TableStackLabels />}
                  {!embed && <DesignBackground />}
                  <div
                    data-tayfi-workspace={embed ? undefined : ""}
                    className="app-shell relative z-[1] flex min-h-screen flex-col bg-background"
                  >
                    {!embed && <SkipLink />}
                    {!embed && <KeyboardShortcuts />}
                    <div className="print:hidden">
                      {!embed && <SiteHeader />}
                      {!embed && <RadarUpdatesStrip />}
                    </div>
                    {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
                    <main id="main-content" className="flex-1">
                      <FeatureRouteBoundary>
                        <Outlet />
                      </FeatureRouteBoundary>
                    </main>
                    {!embed && (
                      <FooterAttribution className="mx-4 mt-6 pb-6 print:hidden sm:mx-6" />
                    )}
                  </div>
                </FeatureProvider>
              </RadarStoreProvider>
            </RadarSearchProvider>
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/** First tab stop on every page: jumps keyboard users past the header to the page content. */
function SkipLink() {
  const { tx } = useI18n();
  return (
    <a
      href="#main-content"
      onClick={(e) => {
        e.preventDefault();
        const main = document.getElementById("main-content");
        if (!main) return;
        main.setAttribute("tabindex", "-1");
        main.focus();
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg"
    >
      {tx("Skip to main content")}
    </a>
  );
}
