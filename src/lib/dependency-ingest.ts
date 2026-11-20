// Verification for CI dependency-scan summaries posted to /api/public/dependency-scan.
// HMAC-SHA256 over `${timestamp}.${nonce}.${body}` with a server-only secret; bounded body; strict
// schema; repository/workflow identity checked against server configuration. The database enforces
// nonce/run replay protection and dedup (dependency_scan_ingest). Pure: no I/O.
import { z } from "zod";

export const MAX_INGEST_BYTES = 128 * 1024;
export const MAX_SKEW_SECONDS = 300;
export const DEFAULT_REPOSITORY = "e20etools/technology-radar-live";
export const ALLOWED_WORKFLOWS = ["Dependency scan"] as const;

const finding = z
  .object({
    package: z
      .string()
      .min(1)
      .max(214)
      .regex(/^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i),
    version: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[0-9A-Za-z.+_-]+$/),
    advisory_id: z
      .string()
      .regex(/^(GHSA(-[23456789cfghjmpqrvwx]{4}){3}|CVE-\d{4}-\d{4,7}|NPM-\d{1,10})$/),
    severity: z.enum(["low", "moderate", "high", "critical", "unknown"]),
    exposure: z.enum(["production", "development", "unknown"]),
    patched: z
      .string()
      .max(100)
      .regex(/^[0-9A-Za-z.+_-]*$/)
      .nullable(),
  })
  .strict();

export const ingestSchema = z
  .object({
    schema: z.literal(1),
    repository: z.string().regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/),
    workflow: z.string().min(1).max(100),
    run_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    run_attempt: z.number().int().min(1).max(100),
    sha: z.string().regex(/^[0-9a-f]{40}$/),
    event: z.enum(["schedule", "push", "workflow_dispatch", "release"]),
    scan_status: z.enum(["complete", "incomplete"]),
    incomplete_reasons: z.array(z.string().max(120)).max(20),
    findings: z.array(finding).max(500),
  })
  .strict();
export type IngestPayload = z.infer<typeof ingestSchema>;

export type IngestCheck =
  | { ok: true; payload: IngestPayload; nonce: string; sentAt: Date }
  | { ok: false; status: number; code: string };

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function signIngest(secret: string, ts: string, nonce: string, body: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(`${ts}.${nonce}.${body}`)));
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function verifyIngest(input: {
  headers: Headers;
  body: string;
  secret: string | undefined;
  repository: string;
  now?: number;
}): Promise<IngestCheck> {
  if (!input.secret || input.secret.length < 32)
    return { ok: false, status: 503, code: "not_configured" };
  if (enc.encode(input.body).length > MAX_INGEST_BYTES)
    return { ok: false, status: 413, code: "too_large" };
  const ts = input.headers.get("x-dep-timestamp") ?? "";
  const nonce = input.headers.get("x-dep-nonce") ?? "";
  const sig = (input.headers.get("x-dep-signature") ?? "").replace(/^sha256=/, "");
  if (!/^\d{10}$/.test(ts) || !/^[A-Za-z0-9_-]{22,64}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig))
    return { ok: false, status: 401, code: "unauthorized" };
  const expected = await signIngest(input.secret, ts, nonce, input.body);
  if (!safeEqual(expected, sig)) return { ok: false, status: 401, code: "unauthorized" };
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(now - Number(ts)) > MAX_SKEW_SECONDS)
    return { ok: false, status: 401, code: "stale" };
  let json: unknown;
  try {
    json = JSON.parse(input.body);
  } catch {
    return { ok: false, status: 400, code: "invalid_json" };
  }
  const parsed = ingestSchema.safeParse(json);
  if (!parsed.success) return { ok: false, status: 400, code: "invalid_payload" };
  if (parsed.data.repository !== input.repository)
    return { ok: false, status: 403, code: "wrong_repository" };
  if (!(ALLOWED_WORKFLOWS as readonly string[]).includes(parsed.data.workflow))
    return { ok: false, status: 403, code: "wrong_workflow" };
  return { ok: true, payload: parsed.data, nonce, sentAt: new Date(Number(ts) * 1000) };
}
