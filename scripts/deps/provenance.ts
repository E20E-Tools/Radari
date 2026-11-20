// Binds generated dependency reports to the run that produced them. A report whose provenance
// does not match the current run (stale file, different commit/attempt or lockfile) is never
// displayed, uploaded or delivered as this run's result.
import { createHash } from "node:crypto";

export type Provenance = {
  sha: string;
  run_id: string;
  run_attempt: string;
  generated_at: string;
  lock_sha256: string;
};

export const lockDigest = (lockText: string) => createHash("sha256").update(lockText).digest("hex");

export function currentRun(env: Record<string, string | undefined>, lockText: string) {
  return {
    sha: env["GITHUB_SHA"] ?? "local",
    run_id: env["GITHUB_RUN_ID"] ?? "local",
    run_attempt: env["GITHUB_RUN_ATTEMPT"] ?? "1",
    lock_sha256: lockDigest(lockText),
  };
}

export function makeProvenance(
  env: Record<string, string | undefined>,
  lockText: string,
  now = new Date(),
): Provenance {
  return { ...currentRun(env, lockText), generated_at: now.toISOString() };
}

/** Returns a reason when the report must not be treated as this run's result, else null. */
export function provenanceMismatch(
  stored: unknown,
  env: Record<string, string | undefined>,
  lockText: string,
): string | null {
  if (!stored || typeof stored !== "object") return "missing provenance";
  const p = stored as Partial<Provenance>;
  const cur = currentRun(env, lockText);
  for (const k of ["sha", "run_id", "run_attempt", "lock_sha256"] as const)
    if (p[k] !== cur[k]) return `provenance ${k} does not match this run`;
  if (!p.generated_at || Number.isNaN(Date.parse(p.generated_at))) return "missing generation time";
  return null;
}
