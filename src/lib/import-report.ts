/** Result of an all-or-nothing Add/Update/Merge import (`radar_import_batch`). */
export interface ImportFailure {
  row: number;
  id: string | null;
  name: string | null;
  error: string;
}
export type ImportOutcome =
  | { ok: true; adds: number; updates: number; skipped: number; total: number }
  | { ok: false; total: number; failed: ImportFailure[]; message: string };

/** Turns the database reply or error into an exact report; never reports success on failure. */
export function toImportOutcome(
  data: unknown,
  error: { message?: string; details?: string | null } | null,
): ImportOutcome {
  if (!error && data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    const num = (k: string) => (typeof d[k] === "number" ? (d[k] as number) : 0);
    return {
      ok: true,
      adds: num("adds"),
      updates: num("updates"),
      skipped: num("skipped"),
      total: num("total"),
    };
  }
  if (error?.message?.includes("import_failed") && error.details) {
    try {
      const p = JSON.parse(error.details) as { failed?: ImportFailure[]; total?: number };
      if (Array.isArray(p.failed) && p.failed.length)
        return { ok: false, total: p.total ?? 0, failed: p.failed, message: "import_failed" };
    } catch {
      /* fall through */
    }
  }
  return { ok: false, total: 0, failed: [], message: error?.message ?? "no_response" };
}
