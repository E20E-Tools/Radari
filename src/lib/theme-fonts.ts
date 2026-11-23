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
