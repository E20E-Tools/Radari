// Trusted notice delivery: posts the bounded scan summary to the app's signed ingestion endpoint.
// Runs only in the non-PR step of .github/workflows/dependency-scan.yml when the repository variable
// DEPENDENCY_NOTICES_ENABLED is "true". Never prints the secret or the response body.
import { readFileSync } from "node:fs";
import { signIngest } from "../src/lib/dependency-ingest";
import { join, dirname } from "node:path";
import { provenanceMismatch } from "./deps/provenance";

const env = process.env;
const url = env["DEPENDENCY_SCAN_INGEST_URL"] ?? "";
const secret = env["DEPENDENCY_SCAN_INGEST_SECRET"] ?? "";
if (!/^https:\/\/[a-z0-9.-]+\/api\/public\/dependency-scan$/i.test(url) || secret.length < 32) {
  console.log("notice delivery not configured; skipping");
  process.exit(0);
}
const event = env["GITHUB_EVENT_NAME"];
if (!["schedule", "push", "workflow_dispatch", "release"].includes(event ?? "")) {
  console.log(`event ${event} never delivers notices`);
  process.exit(0);
}
const summaryPath = process.argv[2] ?? "dep-scan/ingest-summary.json";
// Never attach this run's identity to a report produced by another run or lockfile.
let stored: unknown = null;
try {
  stored = JSON.parse(readFileSync(join(dirname(summaryPath), "provenance.json"), "utf8"));
} catch {
  stored = null;
}
const mismatch = provenanceMismatch(stored, env, readFileSync("bun.lock", "utf8"));
if (mismatch) {
  console.log(`report not delivered: ${mismatch}`);
  process.exit(1);
}
const summary = JSON.parse(readFileSync(summaryPath, "utf8")) as object;
const body = JSON.stringify({
  ...summary,
  repository: env["GITHUB_REPOSITORY"],
  workflow: env["GITHUB_WORKFLOW"],
  run_id: Number(env["GITHUB_RUN_ID"]),
  run_attempt: Number(env["GITHUB_RUN_ATTEMPT"] ?? "1"),
  sha: env["GITHUB_SHA"],
  event,
});
const ts = String(Math.floor(Date.now() / 1000));
const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
const sig = await signIngest(secret, ts, nonce, body);
const res = await fetch(url, {
  method: "POST",
  redirect: "error",
  signal: AbortSignal.timeout(20_000),
  headers: {
    "content-type": "application/json",
    "x-dep-timestamp": ts,
    "x-dep-nonce": nonce,
    "x-dep-signature": `sha256=${sig}`,
  },
  body,
});
await res.body?.cancel();
console.log(`notice delivery HTTP ${res.status}`);
process.exit(res.ok ? 0 : 1);
