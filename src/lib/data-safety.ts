import type { Category, RadarItem, RadarSettings } from "./radar-types";
import {
  EXTRA_TEXT_FIELDS,
  FIELD_LIMITS,
  LINK_FIELDS,
  TAG_LIMIT,
  TAG_MAX_CHARS,
  neutralizeFormula,
  safeCsvCell,
} from "./item-field-rules";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** Absolute sheet limit, and the limit for replace mode (matches radar_replace_all). */
export const MAX_ROWS = 2000;
/** Limit for add/update/merge batches (matches radar_import_batch). */
export const MAX_BATCH_ROWS = 1000;
export const BACKUP_SCHEMA_VERSION = 2;

export type ImportMode = "add" | "update" | "merge" | "replace";

/** Checked before the file is parsed, so huge files never reach the parser. */
export function checkFileSize(bytes: number): string | null {
  return bytes > MAX_FILE_BYTES
    ? `File is ${(bytes / 1048576).toFixed(1)} MB — the limit is 5 MB`
    : null;
}
export function checkRowCount(rows: number, mode: ImportMode = "replace"): string | null {
  const limit = mode === "replace" ? MAX_ROWS : MAX_BATCH_ROWS;
  return rows > limit ? `File has ${rows} rows — the limit for this mode is ${limit}` : null;
}

/** Removes control characters, caps length and neutralises spreadsheet formulas. */
export function cleanText(v: unknown, max = 5000): { text: string; formula: boolean } {
  const c = neutralizeFormula(v);
  return { text: c.text.slice(0, max), formula: c.formula };
}

const TEXT_FIELDS = [
  "name",
  "nameAr",
  "description",
  "descriptionAr",
  "rationale",
  "rationaleAr",
  "badge",
  "badgeAr",
  ...EXTRA_TEXT_FIELDS,
  ...LINK_FIELDS,
] as const;

/** Cleans control characters and formulas in every text field, including the optional columns. */
export function sanitizeItems(items: RadarItem[]): { items: RadarItem[]; problems: string[] } {
  const problems: string[] = [];
  const out = items.map((it) => {
    const copy = { ...it } as RadarItem & Record<string, unknown>;
    for (const f of TEXT_FIELDS) {
      if (copy[f] === undefined) continue;
      const c = cleanText(copy[f], FIELD_LIMITS[f]);
      if (c.formula) problems.push(`${it.id}: ${f} looked like a formula — stored as plain text`);
      copy[f] = c.text;
    }
    copy.tags = (it.tags ?? []).slice(0, TAG_LIMIT).map((t) => cleanText(t, TAG_MAX_CHARS).text);
    return copy as RadarItem;
  });
  return { items: out, problems };
}

/** Non-destructive modes: never delete. Replace is handled by the atomic server operation. */
export function planImport(
  current: RadarItem[],
  incoming: RadarItem[],
  mode: Exclude<ImportMode, "replace">,
) {
  const ids = new Set(current.map((i) => i.id));
  const adds = incoming.filter((i) => !ids.has(i.id));
  const updates = incoming.filter((i) => ids.has(i.id));
  const upserts = mode === "add" ? adds : mode === "update" ? updates : incoming;
  return {
    upserts,
    skipped: incoming.length - upserts.length,
    adds: mode === "update" ? 0 : adds.length,
    updates: mode === "add" ? 0 : updates.length,
  };
}

export function errorReportCsv(problems: string[]): string {
  return ["#,problem", ...problems.map((p, i) => `${i + 1},${safeCsvCell(p)}`)].join("\n");
}

export interface BackupFile {
  app: "ea-radar";
  version: number;
  schemaVersion?: number;
  exportedAt: string;
  itemCount?: number;
  checksum?: string;
  settings: RadarSettings;
  categories: Category[];
  items: RadarItem[];
  _readme?: unknown;
}

/** Stable JSON (sorted keys) so the checksum doesn't depend on key order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export async function checksumOf(data: {
  settings: unknown;
  categories: unknown;
  items: unknown;
}): Promise<string> {
  const bytes = new TextEncoder().encode(
    canonical({ settings: data.settings, categories: data.categories, items: data.items }),
  );
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function buildBackup(
  settings: RadarSettings,
  categories: Category[],
  items: RadarItem[],
  readme?: unknown,
): Promise<BackupFile> {
  return {
    _readme: readme,
    app: "ea-radar",
    version: BACKUP_SCHEMA_VERSION,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    itemCount: items.length,
    checksum: await checksumOf({ settings, categories, items }),
    settings,
    categories,
    items,
  };
}

export type BackupCheck =
  { ok: true; backup: BackupFile; warnings: string[] } | { ok: false; error: string };

/** Parses, migrates legacy files and verifies integrity before any restore. */
export async function verifyBackup(text: string): Promise<BackupCheck> {
  let parsed: Partial<BackupFile>;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "File is not valid JSON" };
  }
  if (!parsed || typeof parsed !== "object" || parsed.app !== "ea-radar")
    return { ok: false, error: "Not a radar backup file" };
  if (
    !Array.isArray(parsed.items) ||
    !Array.isArray(parsed.categories) ||
    !parsed.settings ||
    typeof parsed.settings !== "object"
  )
    return { ok: false, error: "Backup is missing settings, quadrants or technologies" };
  const ver = parsed.schemaVersion ?? parsed.version ?? 1;
  if (typeof ver !== "number" || ver > BACKUP_SCHEMA_VERSION)
    return { ok: false, error: `Backup version ${String(ver)} is newer than this app supports` };
  const warnings: string[] = [];
  if (ver < 2) {
    warnings.push("Older backup without a checksum — integrity can't be proven");
    // Legacy migration: fill fields added since version 1.
    parsed.items = parsed.items.map((i) => ({
      ...i,
      tags: Array.isArray(i.tags) ? i.tags : [],
      history: Array.isArray(i.history) ? i.history : [],
      status: i.status ?? "no-change",
    }));
  } else {
    if (parsed.itemCount !== parsed.items.length)
      return {
        ok: false,
        error: `Item count mismatch: header says ${parsed.itemCount}, file has ${parsed.items.length}`,
      };
    const sum = await checksumOf(parsed as BackupFile);
    if (sum !== parsed.checksum)
      return { ok: false, error: "Checksum mismatch — the file was changed or damaged" };
  }
  return {
    ok: true,
    backup: { ...(parsed as BackupFile), schemaVersion: BACKUP_SCHEMA_VERSION },
    warnings,
  };
}
