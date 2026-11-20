/** Footer credit line: defaults and link validation shared by the footer and Settings. */
export const FOOTER_DEFAULTS = {
  prefix: "Build with",
  first: "E20E.Tools",
  firstUrl: "https://e20e.tools",
  second: "DT.Guide",
  secondUrl: "https://dt.guide",
} as const;

/** Only absolute https links (max 300 chars) are allowed; anything else means "no link". */
export function safeFooterUrl(raw: string | undefined | null): string | null {
  const v = (raw ?? "").trim();
  if (!v || v.length > 300 || !/^https:\/\/[^\s"<>]+$/i.test(v)) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Saved URL value: undefined keeps the default link, "" means no link. */
export function resolveFooterUrl(saved: string | undefined, fallback: string): string | null {
  return saved === undefined ? fallback : safeFooterUrl(saved);
}
