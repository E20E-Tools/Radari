// Pure checks for append-only migrations. The CLI (check-migrations.ts) supplies the files,
// the journal and — when available — the trusted base revision's files.
export type JournalEntry = { idx: number; tag: string; when: number };
export type MigrationFiles = Map<string, string>; // "<tag>.sql" -> SQL text

export function checkJournal(files: MigrationFiles, entries: JournalEntry[]): string[] {
  const errors: string[] = [];
  const seenTags = new Map<string, number>();
  const seenIdx = new Map<number, number>();
  for (const e of entries) {
    seenTags.set(e.tag, (seenTags.get(e.tag) ?? 0) + 1);
    seenIdx.set(e.idx, (seenIdx.get(e.idx) ?? 0) + 1);
  }
  for (const [t, n] of seenTags) if (n > 1) errors.push(`duplicate journal tag: ${t}`);
  for (const [i, n] of seenIdx) if (n > 1) errors.push(`duplicate journal idx: ${i}`);
  entries.forEach((e, pos) => {
    if (pos > 0 && e.idx <= entries[pos - 1]!.idx)
      errors.push(`journal idx out of order at ${e.tag}`);
    const prefix = Number(e.tag.slice(0, 4));
    if (Number.isFinite(prefix) && prefix !== e.idx)
      errors.push(`tag/idx mismatch: ${e.tag} idx ${e.idx}`);
  });
  for (const f of files.keys())
    if (!seenTags.has(f.replace(/\.sql$/, ""))) errors.push(`not in journal: ${f}`);
  for (const t of seenTags.keys())
    if (!files.has(`${t}.sql`)) errors.push(`journal entry missing file: ${t}`);
  for (const [f, sql] of files) {
    if (/\bDISABLE\s+ROW\s+LEVEL\s+SECURITY\b/i.test(sql)) errors.push(`${f}: disables RLS`);
    if (/GRANT\s+ALL[^;]*TO\s+anon/i.test(sql)) errors.push(`${f}: grants ALL to anon`);
  }
  return errors;
}

/** Every migration in the trusted base must still exist, byte-identical. New files may be added. */
export function checkAppendOnly(base: MigrationFiles, head: MigrationFiles): string[] {
  const errors: string[] = [];
  for (const [f, sql] of base) {
    const now = head.get(f);
    if (now === undefined) errors.push(`committed migration removed: ${f}`);
    else if (now !== sql) errors.push(`committed migration edited: ${f}`);
  }
  return errors;
}
