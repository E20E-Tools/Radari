#!/usr/bin/env node
// Prints the one-time code for the first-administrator page (/setup).
// Docker:      docker compose exec app node selfhost/scripts/setup-code.mjs
// Kubernetes:  kubectl exec deploy/<release>-tech-radar -- node selfhost/scripts/setup-code.mjs
import { setupCode } from "./lib.mjs";

if (!process.env.APP_SECRET) {
  console.error("APP_SECRET is not set in this environment.");
  process.exit(1);
}
const site = (process.env.SITE_URL || "").replace(/\/+$/, "");
console.log(`Setup code: ${setupCode(process.env.APP_SECRET)}`);
if (site) console.log(`Open ${site}/setup to create the first administrator.`);
