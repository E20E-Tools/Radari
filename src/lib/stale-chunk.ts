import { reportStaleBuildSuspected } from "./version-check";

/**
 * After a new deploy, a page opened before it may ask for code files that no longer exist
 * (their names change with every build). Vite reports this as a "preload error". The page is
 * never reloaded automatically (unsaved work would be lost): the new-version notice is asked to
 * re-check /version.json, so it offers "Reload" to the person.
 */
let installed = false;

export function installStaleChunkNotice(): void {
  if (typeof window === "undefined" || installed) return;
  installed = true;
  window.addEventListener("vite:preloadError", () => reportStaleBuildSuspected(true));
}
