/**
 * After a new deploy, a page opened before it may ask for code files that no longer exist
 * (their names change with every build). Vite reports this as a "preload error". Reload the page
 * once so it picks up the new version; the session flag stops a reload loop if the file is
 * genuinely missing.
 */
export const STALE_RELOAD_KEY = "stale_chunk_reload_at";

export function shouldReloadForStaleChunk(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || now - lastReloadAt > 60_000;
}

let installed = false;

export function installStaleChunkReload(): void {
  if (typeof window === "undefined" || installed) return;
  installed = true;
  window.addEventListener("vite:preloadError", (event) => {
    let last: number | null = null;
    try {
      const raw = window.sessionStorage.getItem(STALE_RELOAD_KEY);
      last = raw ? Number(raw) : null;
    } catch {
      last = null;
    }
    const now = Date.now();
    if (!shouldReloadForStaleChunk(last, now)) return;
    event.preventDefault();
    try {
      window.sessionStorage.setItem(STALE_RELOAD_KEY, String(now));
    } catch {
      /* storage blocked: still reload once */
    }
    window.location.reload();
  });
}
