// Shared fail-closed boundary for the permission runner; never accept a hosted connection.
export function isDisposableDatabase(env: Record<string, string | undefined>): boolean {
  const marker = env.RADAR_DISPOSABLE_DB;
  return Boolean(marker?.startsWith("/tmp/radar-db-") && env.PGHOST === marker);
}
