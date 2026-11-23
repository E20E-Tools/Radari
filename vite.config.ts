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

// Vercel Cron for the weekly AI trends report (src/lib/ai-trends-job.ts TRENDS_SCHEDULE: Monday
// 05:17 UTC = 08:17 Riyadh). Added only when CRON_SECRET exists in the build environment, so the
// job is never called without its bearer secret. A call still does nothing while the "ai_trends"
// service or weekly admission is off.
const TRENDS_CRON = { path: "/api/public/jobs/ai-trends", schedule: "17 5 * * 1" };
const vercelCrons = process.env["CRON_SECRET"] ? [TRENDS_CRON] : [];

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
