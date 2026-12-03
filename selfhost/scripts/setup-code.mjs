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
// Once an administrator exists the page is closed: say so instead of printing a code.
const done = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/setup`)
  .then((r) => r.text())
  .then((t) => t.includes("Setup is complete"))
  .catch(() => false);
if (done) {
  console.log(`An administrator already exists. Sign in at ${site || "the site"}/auth.`);
} else {
  console.log(`Setup code: ${setupCode(process.env.APP_SECRET)}`);
  if (site) console.log(`Open ${site}/setup to create the first administrator.`);
}
