#!/usr/bin/env node
// Tech Radar self-hosted: container / service entry point.
// Derives the app's environment, brings the database up to date (unless MIGRATE_ON_START=false),
// then starts the built server (.output/server/index.mjs).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deploymentEnv, derivedEnv, setupCode } from "./lib.mjs";
import { migrate } from "./migrate.mjs";

const root = process.env.SELFHOST_ROOT || join(dirname(fileURLToPath(import.meta.url)), "..", "..");
Object.assign(process.env, derivedEnv(process.env));
// The image sets SELFHOST_VERSION; a run from a checkout reads the release file.
if (!process.env.SELFHOST_VERSION && existsSync(join(root, "selfhost/VERSION")))
  process.env.SELFHOST_VERSION = readFileSync(join(root, "selfhost/VERSION"), "utf8").trim();
Object.assign(process.env, deploymentEnv(process.env));

if (process.env.MIGRATE_ON_START !== "false") {
  if (!process.env.DATABASE_OWNER_URL) {
    console.error(
      "[start] DATABASE_OWNER_URL is not set; set MIGRATE_ON_START=false if migrations run elsewhere.",
    );
    process.exit(1);
  }
  try {
    await migrate({});
  } catch (e) {
    console.error(`[start] database migration failed: ${e.message}`);
    process.exit(1);
  }
}
// The owner connection is only for migrations; the server never sees it.
delete process.env.DATABASE_OWNER_URL;

const server = join(root, ".output/server/index.mjs");
if (!existsSync(server)) {
  console.error("[start] .output/server/index.mjs is missing: build first (bun run build).");
  process.exit(1);
}
console.log(
  `[start] Tech Radar ${process.env.SELFHOST_VERSION || "dev"} on port ${process.env.PORT} (${process.env.SITE_URL})`,
);
// Platforms without a terminal step (Coolify's compose file) ask for the first-administrator code
// in the log: it is derived from APP_SECRET and only works while no administrator exists.
if (process.env.SETUP_CODE_IN_LOG === "true" && process.env.APP_SECRET) {
  const site = (process.env.SITE_URL || "").replace(/\/+$/, "");
  console.log(
    `[start] First administrator: open ${site || "the site"}/setup and enter the code ${setupCode(process.env.APP_SECRET)} (it stops working once an administrator exists).`,
  );
}
await import(pathToFileURL(server).href);
