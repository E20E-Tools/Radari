import { describe, expect, test } from "bun:test";
import {
  DEFAULT_REPOSITORY,
  MAX_INGEST_BYTES,
  signIngest,
  verifyIngest,
} from "./dependency-ingest";

const SECRET = "s".repeat(40);
const NOW = 1_800_000_000_000;
const ts = String(Math.floor(NOW / 1000));
const nonce = "abcdefghijklmnopqrstuvwxyz012345";
const payload = {
  schema: 1,
  repository: DEFAULT_REPOSITORY,
  workflow: "Dependency scan",
  run_id: 123,
  run_attempt: 1,
  sha: "a".repeat(40),
  event: "schedule",
  scan_status: "complete",
  incomplete_reasons: [],
  findings: [
    {
      package: "minimatch",
      version: "3.1.5",
      advisory_id: "GHSA-g3hv-75wg-m249",
      severity: "moderate",
      exposure: "development",
      patched: "11.0.1",
    },
  ],
};
async function req(
  body: unknown,
  over: Partial<{ ts: string; nonce: string; sig: string; secret: string }> = {},
) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const t = over.ts ?? ts;
  const n = over.nonce ?? nonce;
  const sig = over.sig ?? (await signIngest(SECRET, t, n, text));
  return verifyIngest({
    headers: new Headers({
      "x-dep-timestamp": t,
      "x-dep-nonce": n,
      "x-dep-signature": `sha256=${sig}`,
    }),
    body: text,
    secret: over.secret ?? SECRET,
    repository: DEFAULT_REPOSITORY,
    now: NOW,
  });
}

describe("dependency ingest verification", () => {
  test("valid signed payload is accepted", async () => {
    const r = await req(payload);
    expect(r.ok).toBe(true);
  });
  test("missing/short secret means not configured", async () => {
    expect(await req(payload, { secret: "short" })).toMatchObject({ ok: false, status: 503 });
  });
  test("bad signature, missing headers rejected", async () => {
    expect(await req(payload, { sig: "0".repeat(64) })).toMatchObject({
      status: 401,
      code: "unauthorized",
    });
    expect(await req(payload, { nonce: "x" })).toMatchObject({ status: 401 });
  });
  test("stale or future timestamps rejected (replay window)", async () => {
    expect(await req(payload, { ts: String(Number(ts) - 301) })).toMatchObject({ code: "stale" });
    expect(await req(payload, { ts: String(Number(ts) + 301) })).toMatchObject({ code: "stale" });
  });
  test("oversized body rejected before parsing", async () => {
    expect(await req("x".repeat(MAX_INGEST_BYTES + 1))).toMatchObject({ status: 413 });
  });
  test("malformed JSON and schema violations rejected", async () => {
    expect(await req("{not json")).toMatchObject({ code: "invalid_json" });
    expect(await req({ ...payload, extra: 1 })).toMatchObject({ code: "invalid_payload" });
    expect(await req({ ...payload, recipients: ["x@y.z"] })).toMatchObject({
      code: "invalid_payload",
    });
    expect(await req({ ...payload, link: "https://evil.example" })).toMatchObject({
      code: "invalid_payload",
    });
    expect(await req({ ...payload, event: "pull_request" })).toMatchObject({
      code: "invalid_payload",
    });
    expect(
      await req({ ...payload, findings: Array.from({ length: 501 }, () => payload.findings[0]) }),
    ).toMatchObject({ code: "invalid_payload" });
    expect(
      await req({
        ...payload,
        findings: [{ ...payload.findings[0], advisory_id: "javascript:alert(1)" }],
      }),
    ).toMatchObject({ code: "invalid_payload" });
  });
  test("repository and workflow identity enforced", async () => {
    expect(await req({ ...payload, repository: "attacker/fork" })).toMatchObject({
      status: 403,
      code: "wrong_repository",
    });
    expect(await req({ ...payload, workflow: "Other" })).toMatchObject({
      status: 403,
      code: "wrong_workflow",
    });
  });
});
