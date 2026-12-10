#!/usr/bin/env node
// Keeps the backup script inside docker-compose.coolify.yml in step with selfhost/backup/backup.sh.
//   node selfhost/scripts/coolify-compose.mjs --write   rewrite the copy in the compose file
//   node selfhost/scripts/coolify-compose.mjs --check   fail when the copy differs (CI)
// Why a copy: Coolify deletes the cloned repository after a deployment, so the compose file cannot
// bind-mount selfhost/backup/backup.sh. Compose reads "$" as a variable, so every "$" is doubled.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const composePath = join(root, "docker-compose.coolify.yml");
const script = readFileSync(join(root, "selfhost/backup/backup.sh"), "utf8");
const compose = readFileSync(composePath, "utf8");

const BEGIN = "    # BEGIN backup.sh\n";
const END = "    # END backup.sh\n";
const start = compose.indexOf(BEGIN);
const end = compose.indexOf(END);
if (start < 0 || end < start) {
  console.error("[coolify-compose] the BEGIN/END backup.sh markers are missing");
  process.exit(1);
}
const body = script
  .replace(/\r\n/g, "\n")
  .replace(/\n$/, "")
  .replaceAll("$", "$$$$")
  .split("\n")
  .map((line) => (line ? `      ${line}` : ""))
  .join("\n");
const wanted = `${compose.slice(0, start + BEGIN.length)}    content: |\n${body}\n${compose.slice(end)}`;

if (process.argv.includes("--write")) {
  writeFileSync(composePath, wanted);
  console.log("[coolify-compose] docker-compose.coolify.yml updated");
} else if (wanted !== compose) {
  console.error(
    "[coolify-compose] docker-compose.coolify.yml has an old copy of backup.sh: run node selfhost/scripts/coolify-compose.mjs --write",
  );
  process.exit(1);
} else {
  console.log("[coolify-compose] backup.sh copy is current");
}
