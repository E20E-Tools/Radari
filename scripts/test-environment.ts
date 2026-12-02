// Tooling only; hosted credentials and runtime preloads must never reach disposable tests.
export function localTestEnvironment(
  source: Record<string, string | undefined>,
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const key of [
    "PATH",
    "HOME",
    "TMPDIR",
    // Windows: temp folder and system root (os.tmpdir(), PostgreSQL tools); paths only, no secrets.
    "TEMP",
    "TMP",
    "SYSTEMROOT",
    "LANG",
    "LC_ALL",
    "PLAYWRIGHT_BROWSERS_PATH",
    "PYTHONPATH",
    "R10_REHEARSAL",
    "R11_REHEARSAL",
    "R11_UNDO",
    "FEATURE_ARCHY_ONLY",
    "BATCH3_STYLES",
    // UI quality gate page and view filters for local re-runs (no secrets).
    "UI_GATE_ONLY",
    "UI_GATE_VARIANTS",
    "UI_GATE_PROGRESS",
  ]) {
    const value = source[key];
    if (value) clean[key] = value;
  }
  return clean;
}
