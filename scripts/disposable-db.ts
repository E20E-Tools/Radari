// Shared fail-closed boundary for the permission runner; never accept a hosted connection.
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, resolve } from "node:path";

/**
 * True only for the throwaway cluster the DB runners create: PGHOST must be the marker itself, a
 * socket directory (never a host name), named radar-db-* directly inside /tmp or the system temp
 * folder. Windows has no /tmp, so its temp folder (os.tmpdir()) is the second accepted location.
 */
export function isDisposableDatabase(
  env: Record<string, string | undefined>,
  tempRoot: string = tmpdir(),
): boolean {
  const marker = env.RADAR_DISPOSABLE_DB;
  if (!marker || env.PGHOST !== marker) return false;
  // A ".." part could lead out of the temp folder (e.g. /tmp/radar-db-x/../..), so none is allowed.
  if (marker.split(/[\\/]/).includes("..")) return false;
  if (/^\/tmp\/radar-db-[^/\\]+$/.test(marker)) return true;
  if (!isAbsolute(marker) || !basename(marker).startsWith("radar-db-")) return false;
  const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
  return same(dirname(marker), tempRoot);
}
