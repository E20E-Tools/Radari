#!/usr/bin/env node
// A public repository must never queue jobs for our own server: its runner group does not accept
// public repositories, so such a job waits forever (and would run outside code if that ever changed).
// Fails when a workflow job asks for a self-hosted runner without an `if:` that limits it to the
// private repository (github.repository == 'E20E-Tools/...').
// Plain Node, no dependencies, so the same file works in every self-host repository.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2] ?? ".github/workflows";
const bad = [];

for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
  const lines = readFileSync(path.join(dir, file), "utf8").split(/\r?\n/);
  let inJobs = false;
  let job = null;
  const jobs = [];
  for (const line of lines) {
    if (/^jobs:\s*$/.test(line)) {
      inJobs = true;
      continue;
    }
    if (inJobs && /^\S/.test(line) && !/^\s*#/.test(line)) inJobs = false;
    if (!inJobs) continue;
    const head = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(#.*)?$/);
    if (head) {
      job = { name: head[1], runsOn: "", cond: "" };
      jobs.push(job);
      continue;
    }
    if (!job) continue;
    const runs = line.match(/^ {4}runs-on:\s*(.*)$/);
    if (runs) job.runsOn = runs[1];
    const cond = line.match(/^ {4}if:\s*(.*)$/);
    if (cond) job.cond = cond[1];
  }
  for (const j of jobs) {
    if (!/self-hosted/.test(j.runsOn)) continue;
    if (!/github\.repository\s*==\s*'E20E-Tools\/[A-Za-z0-9._-]+'/.test(j.cond))
      bad.push(
        `${file}: job "${j.name}" uses a self-hosted runner without \`if: github.repository == 'E20E-Tools/<private repo>'\``,
      );
  }
}

if (bad.length) {
  console.error(
    "Self-hosted runners in a public repository:\n" +
      bad.map((b) => "  - " + b).join("\n"),
  );
  process.exit(1);
}
console.log(
  "No workflow job of this repository asks for a self-hosted runner without a repository guard.",
);
