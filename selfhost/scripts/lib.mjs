// Tech Radar self-hosted: helpers shared by the start, setup-code and job scripts.
import { hkdfSync } from "node:crypto";

export function derive(secret, purpose, length = 32) {
  return Buffer.from(hkdfSync("sha256", secret, "tech-radar-selfhost", purpose, length));
}

/** Must match setupCode() in src/selfhost/server/tokens.ts. */
export function setupCode(secret) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (const byte of derive(secret, "first-admin-setup-code", 10))
    out += alphabet[byte % alphabet.length];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

/**
 * Deployment identity for Settings > System health > Architecture & diagrams (upstream reads
 * RADAR_DEPLOYMENT_ID, GIT_COMMIT_SHA, RADAR_ENV, RADAR_REGION). Defaults: the release and the
 * commit the image was built from (GIT_COMMIT_SHA, a build argument), and "self-hosted (<platform>)".
 * Without a commit the app falls back to its build id. Values already set are kept.
 */
export function deploymentEnv(env) {
  const out = {};
  const commit = env.GIT_COMMIT_SHA?.trim();
  const version = env.SELFHOST_VERSION?.trim();
  if (!env.RADAR_DEPLOYMENT_ID?.trim() && commit && version)
    out.RADAR_DEPLOYMENT_ID = `selfhost-${version}-${commit.slice(0, 12)}`;
  if (!env.RADAR_ENV?.trim()) out.RADAR_ENV = `self-hosted (${env.RADAR_PLATFORM || "compose"})`;
  return out;
}

/**
 * DATABASE_URL and DATABASE_OWNER_URL built from parts, for platforms that inject each secret as
 * its own variable (ECS, Container Apps, Cloud Run): DB_HOST, DB_PORT (5432), DB_NAME (radar),
 * DB_APP_PASSWORD (the app's login role radar_app), DB_OWNER_USER (radar_owner),
 * DB_OWNER_PASSWORD. Passwords are URL-encoded (managed-database passwords may hold punctuation).
 * URLs already set are kept.
 */
export function databaseEnv(env) {
  const host = env.DB_HOST?.trim();
  if (!host) return {};
  const enc = encodeURIComponent;
  const at = `${host}:${env.DB_PORT || "5432"}/${env.DB_NAME || "radar"}`;
  const out = {};
  if (!env.DATABASE_URL && env.DB_APP_PASSWORD)
    out.DATABASE_URL = `postgres://radar_app:${enc(env.DB_APP_PASSWORD)}@${at}`;
  if (!env.DATABASE_OWNER_URL && env.DB_OWNER_PASSWORD)
    out.DATABASE_OWNER_URL = `postgres://${enc(env.DB_OWNER_USER || "radar_owner")}:${enc(env.DB_OWNER_PASSWORD)}@${at}`;
  return out;
}

/**
 * Environment the app expects, derived from the few values an installation sets
 * (APP_SECRET, DATABASE_URL, SITE_URL). Values already set are kept.
 */
export function derivedEnv(env) {
  const secret = env.APP_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("APP_SECRET must be set (at least 32 characters)");
  const port = env.PORT || "3000";
  const out = {
    PORT: port,
    NITRO_PORT: port,
    HOST: env.HOST || "0.0.0.0",
    // The app's code builds clients from these; the self-host client never calls them.
    SUPABASE_URL: env.SUPABASE_URL || `http://127.0.0.1:${port}`,
    SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_PUBLISHABLE_KEY || "selfhost-anon",
    SUPABASE_SERVICE_ROLE_KEY:
      env.SUPABASE_SERVICE_ROLE_KEY ||
      `selfhost-service-${derive(secret, "service-key", 24).toString("base64url")}`,
    CRON_SECRET: env.CRON_SECRET || derive(secret, "cron-secret", 24).toString("base64url"),
    CLIENT_IP_SOURCE: "cloudflare",
    SITE_URL: (env.SITE_URL || `http://localhost:${port}`).replace(/\/+$/, ""),
    RADAR_PLATFORM: env.RADAR_PLATFORM || "compose",
    ...databaseEnv(env),
  };
  return out;
}
