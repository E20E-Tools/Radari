/** Production address; links in emails, webhooks, the sitemap and canonical tags use it unless overridden. */
export const DEFAULT_SITE_URL = "https://radar.e20e.tools";

/**
 * Public origin of this deployment: SITE_URL on the server, VITE_SITE_URL in the browser bundle.
 * Only http(s) values are accepted; a trailing slash is removed.
 */
export function siteUrl(): string {
  const server = typeof process !== "undefined" ? process.env?.["SITE_URL"] : undefined;
  const client = (import.meta as { env?: Record<string, string | undefined> }).env?.[
    "VITE_SITE_URL"
  ];
  const value = (server || client || "").trim().replace(/\/+$/, "");
  return /^https?:\/\/[^\s/]+$/.test(value) ? value : DEFAULT_SITE_URL;
}
