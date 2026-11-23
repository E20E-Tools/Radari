/** Web fonts the themes can use, with the weights each needs. */
const GOOGLE: Record<string, string> = {
  Sora: "500;600;700",
  Nunito: "400;600;700",
  "IBM Plex Mono": "400;500;600",
  "Playfair Display": "500;600;700",
  Alexandria: "400;500;600;700",
  Geist: "400;500;600;700",
  Orbitron: "500;600;700",
  "JetBrains Mono": "400;500;600",
  "Space Grotesk": "500;600;700",
  "DM Sans": "400;500;600",
};

/** First family named in a CSS font-family value, e.g. `"Alexandria", "Geist", ui-sans-serif` → Alexandria. */
export function firstFamily(value: string): string | null {
  const m = value.trim().match(/^["']?([^"',]+)["']?/);
  return m?.[1]?.trim() || null;
}

/** Only the families the current theme uses (the brand font is always kept). */
export function neededFonts(values: string[], extra: string[] = []): string[] {
  const out = new Set<string>(["Sora", ...extra]);
  for (const v of values) {
    const f = firstFamily(v);
    if (f && GOOGLE[f]) out.add(f);
  }
  return [...out].filter((f) => GOOGLE[f]).sort();
}

export function googleFontsUrl(families: string[]): string | null {
  const parts = families
    .filter((f) => GOOGLE[f])
    .map((f) => `family=${f.replace(/ /g, "+")}:wght@${GOOGLE[f]}`);
  return parts.length ? `https://fonts.googleapis.com/css2?${parts.join("&")}&display=swap` : null;
}

/** Every theme font (the Appearance page previews them all). */
export const ALL_THEME_FONTS = Object.keys(GOOGLE);

/** Adds one stylesheet for the given families unless the same set is already on the page. */
export function loadFonts(families: string[], doc: Document = document): void {
  const href = googleFontsUrl(families);
  if (!href || doc.head.querySelector(`link[href="${href}"]`)) return;
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  doc.head.appendChild(link);
}

/** Browser key for the last font stylesheet this visitor needed (fonts only, no settings). */
export const FONT_CACHE_KEY = "radar-theme-fonts-v1";
const SAFE_FONT_URL = /^https:\/\/fonts\.googleapis\.com\/css2\?[A-Za-z0-9+:;=&@._-]+$/;
export const isSafeFontUrl = (v: unknown): v is string =>
  typeof v === "string" && SAFE_FONT_URL.test(v);

/** Families named in a stylesheet URL built by googleFontsUrl. */
export function familiesInUrl(href: string): string[] {
  return [...href.matchAll(/family=([^:&]+)/g)].map((m) => m[1]!.replace(/\+/g, " "));
}

/**
 * Head script: on a return visit, start loading last visit's theme fonts before the app hydrates
 * (the theme itself still comes from the saved settings). Only a fonts.googleapis.com URL of the
 * expected shape is used.
 */
export const FONT_BOOT_SCRIPT = `(function(){try{var u=localStorage.getItem(${JSON.stringify(FONT_CACHE_KEY)});if(!u||!${SAFE_FONT_URL.toString()}.test(u))return;var l=document.createElement("link");l.rel="stylesheet";l.href=u;l.setAttribute("data-theme-fonts","boot");document.head.appendChild(l);}catch(e){}})();`;
