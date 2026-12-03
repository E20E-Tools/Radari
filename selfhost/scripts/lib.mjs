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
  };
  return out;
}
