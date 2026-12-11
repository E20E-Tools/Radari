// Standalone build config.
//   Dev:   bun run dev      → http://localhost:8080
//   Build: bun run build    → Nitro picks the target: Vercel when built on Vercel,
//          a plain Node server (.output/server/index.mjs) everywhere else.
//          Set NITRO_PRESET to force a target.
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { codeMapPlugin } from "./scripts/code-map";
import { isDisposableDatabase } from "./scripts/disposable-db";

// Vercel Crons (UTC; Riyadh = UTC+3). Added only when CRON_SECRET exists in the build environment,
// so no job is ever called without its bearer secret. Each run still does nothing while its feature
// is off, and delivery stays behind its own hold (delivery_released / schedule switch / email setup).
// At most daily, so the list also fits the Vercel Hobby cron limit.
const TRENDS_CRON = { path: "/api/public/jobs/ai-trends", schedule: "17 5 * * 1" }; // ai-trends-job.ts
const JOB_CRONS = [
  TRENDS_CRON,
  { path: "/api/public/jobs/ticketing", schedule: "23 4 * * *" }, // daily; held until delivery_released
  { path: "/api/public/jobs/lifecycle-refresh", schedule: "41 3 * * *" }, // daily
  { path: "/api/public/jobs/usage-discovery", schedule: "11 2 * * 0" }, // weekly, Sunday
  { path: "/api/public/jobs/exit-plan-reminders", schedule: "29 5 * * 1" }, // weekly, Monday
  { path: "/api/public/jobs/quarterly-report", schedule: "7 6 1 1,4,7,10 *" }, // first day of quarter
  { path: "/api/public/jobs/architecture-snapshot", schedule: "13 3 1 * *" }, // monthly, 1st
];
const vercelCrons = process.env["CRON_SECRET"] ? JOB_CRONS : [];

/** TanStack Start's client entry and runtime packages, which import the app's own modules. */
const isStartRuntime = (id: string) =>
  /default-entry|tanstack-start|@tanstack[\\/](react-start|start-)/.test(id);

/**
 * TanStack Start preloads the client entry and only its direct imports. The entry imports start-app,
 * which imports start-vendor, so pages without SSR (everything under /_authenticated) fetched
 * start-vendor (~145 KB) only after start-app had downloaded: one extra round trip before any data
 * request. List every chunk the entry reaches by static import, so the start manifest preloads them
 * all with the first wave. Metadata only: the emitted code and file names are unchanged.
 */
function preloadEntryStaticImports(): Plugin {
  return {
    name: "radar:preload-entry-static-imports",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle(_options, bundle) {
      for (const entry of Object.values(bundle)) {
        if (entry.type !== "chunk" || !entry.isEntry) continue;
        const reached = new Set<string>();
        const visit = (fileName: string) => {
          const chunk = bundle[fileName];
          if (chunk?.type !== "chunk") return;
          for (const imported of chunk.imports) {
            if (reached.has(imported)) continue;
            reached.add(imported);
            visit(imported);
          }
        };
        visit(entry.fileName);
        entry.imports = [
          ...entry.imports,
          ...[...reached].filter((f) => !entry.imports.includes(f)),
        ];
      }
    },
  };
}

// Self-host test switch: the upstream isolated suites start the app against a local stand-in for
// the hosted backend (supabase-js). In their throwaway-database runs (RADAR_DISPOSABLE_DB) and in the
// CI job that runs them (SELFHOST_UPSTREAM_BACKEND=1), keep supabase-js so they test the shared app
// code as upstream does. Never for a build: every installed site uses the in-app backend, which the
// Self-host workflow tests.
const upstreamBackend =
  isDisposableDatabase(process.env) || process.env["SELFHOST_UPSTREAM_BACKEND"] === "1";

// Self-host: supabase-js is replaced by the in-app backend client (src/selfhost/client).
function selfhostAlias(command: string): Record<string, string> {
  if (!upstreamBackend)
    return {
      "@supabase/supabase-js": fileURLToPath(
        new URL("./src/selfhost/client/index.ts", import.meta.url),
      ),
    };
  if (command === "build")
    throw new Error("the upstream-backend test switch is for test runs only, never for a build");
  return {};
}

// Self-host: the client ignores these; they only satisfy the app's start-up checks.
if (!upstreamBackend) {
  process.env["VITE_SUPABASE_URL"] ||= "https://selfhost.invalid";
  process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||= "selfhost-anon";
}

// Opaque per-build identifier for the new-version notice (src/lib/build-id.ts); not sensitive.
const BUILD_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default defineConfig(({ command }) => ({
  define: {
    __APP_BUILD_ID__: JSON.stringify(BUILD_ID),
    // Self-host: src/server.ts leaves the in-app backend off in the upstream test runs.
    __SELFHOST_UPSTREAM_BACKEND__: JSON.stringify(upstreamBackend),
  },
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
      server: { entry: "server" },
      // Server-only modules must never reach the browser bundle.
      importProtection: {
        behavior: "error",
        client: { files: ["**/server/**"], specifiers: ["server-only"] },
      },
    }),
    ...(command === "build"
      ? [nitro({ preset: "node-server", vercel: { config: { version: 3, crons: vercelCrons } } })]
      : []),
    viteReact(),
    preloadEntryStaticImports(),
    // Settings -> System health -> Component map: built from src/ at build time, server bundle only.
    codeMapPlugin(fileURLToPath(new URL(".", import.meta.url))),
  ],
  // Browser bundle only: fold what every page needs at start-up into a few chunks, and lazily loaded
  // icons into one, instead of ~350 files (164 under 2 KB) with ~108 modulepreloads on first load.
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              groups: [
                // Start-up code is split by library, never by maxSize: maxSize cut it into parts
                // that imported each other in a cycle and the app failed at start-up ("t is not a
                // function"). Libraries never import app code, so these groups cannot cycle; each
                // stays under the per-chunk budget (scripts/check-bundle-size.ts) and keeps its
                // cache across deploys when only app code changes.
                {
                  name: "start-react",
                  tags: ["$initial"],
                  test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                  priority: 6,
                },
                // TanStack Start's own client packages (and its entry) import the app's router and
                // routes; a group that captured them would pull in (includeDependenciesRecursively)
                // the whole start-up graph. They stay with the app code.
                {
                  name: "start-tanstack",
                  tags: ["$initial"],
                  test: (id) => /node_modules[\\/]@tanstack[\\/]/.test(id) && !isStartRuntime(id),
                  priority: 5,
                },
                {
                  name: "start-vendor",
                  tags: ["$initial"],
                  test: (id) => /node_modules[\\/]/.test(id) && !isStartRuntime(id),
                  priority: 4,
                },
                {
                  name: "start-app",
                  tags: ["$initial"],
                  test: (id) => /[\\/]src[\\/]/.test(id) && !/node_modules/.test(id),
                  priority: 2,
                },
                { name: "icons", test: /node_modules[\\/]lucide-react[\\/]/, priority: 1 },
              ],
            },
          },
        },
      },
    },
  },
  css: { transformer: "lightningcss" },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      ...selfhostAlias(command),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      // Reached only through a lazy import (home text blocks). Listed so the dev server bundles
      // it at start-up instead of discovering it mid-session and reloading open pages, which the
      // dev-server browser acceptance runs (U12, home builder) cannot tolerate.
      "react-markdown",
      // Found only after the first page loaded, so the dev server reloaded it mid-import and the
      // quarterly PDF browser run failed with "Failed to fetch dynamically imported module" (CI,
      // 11 Dec 2026).
      "@tanstack/history",
      // Same: found after the first pages loaded, so the dev server reloaded mid-test and the
      // Settings and design-save browser runs failed in CI (11 Dec 2026).
      "@tanstack/router-core",
      "@tanstack/router-core/isServer",
      "@tanstack/router-core/ssr/client",
      "@tanstack/router-core/ssr/server",
      "h3-v2",
      "seroval",
    ],
  },
  server: { host: "localhost", port: 8080 },
}));
