import { isDisposableDatabase } from "./disposable-db";

/** Fail before any request: the launching isolated runner must bind app and DB to one marker. */
export function requireIsolatedIngestion(env: Record<string, string | undefined>): string {
  if (env.TRACK_ISOLATED_TESTS !== "1") throw new Error("ingestion_opt_in_required");
  if (!isDisposableDatabase(env) || env.RADAR_ISOLATED_APP_DB !== env.RADAR_DISPOSABLE_DB)
    throw new Error("isolated_app_database_required");
  if (env.LOVABLE_BROWSER_AUTH_STATUS && env.LOVABLE_BROWSER_AUTH_STATUS !== "no_supabase")
    throw new Error("hosted_session_forbidden");
  const raw = env.TRACK_BASE_URL;
  if (!raw) throw new Error("isolated_app_url_required");
  const url = new URL(raw);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    !url.port ||
    url.port === "8080" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new Error("isolated_app_url_required");
  // The general preview (8080) is deliberately excluded: it shares production data.
  return url.origin;
}
