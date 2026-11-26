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
import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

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
];
const vercelCrons = process.env["CRON_SECRET"] ? JOB_CRONS : [];

// Opaque per-build identifier for the new-version notice (src/lib/build-id.ts); not sensitive.
const BUILD_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export default defineConfig(({ command }) => ({
  define: { __APP_BUILD_ID__: JSON.stringify(BUILD_ID) },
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
      ? [nitro({ vercel: { config: { version: 3, crons: vercelCrons } } })]
      : []),
    viteReact(),
  ],
  css: { transformer: "lightningcss" },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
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
    ],
  },
  server: { host: "localhost", port: 8080 },
}));
