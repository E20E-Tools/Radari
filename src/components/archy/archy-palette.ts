/**
 * Archy's colours follow the site: glasses, face LED and network glow take the theme's primary
 * colour; the shell, visor and limbs use calm neutrals that sit on light and dark pages.
 * Applied at runtime through model-viewer's material API, so the model file stays untouched.
 */
export type ArchyMaterialColors = Record<string, { base: string; emissive?: string }>;

/** Material name prefix (before " | ") → colour role. */
export function archyPalette(primary: string): ArchyMaterialColors {
  return {
    Shell: { base: "#F6F8F7" },
    Visor: { base: "#13221E" },
    Limbs: { base: "#1B2B27" },
    Joints: { base: "#5B6E68" },
    Circuit: { base: "#C9D3CF" },
    Chest: { base: "#0F1F1B" },
    Glasses: { base: primary },
    Face: { base: mix(primary, "#FFFFFF", 0.45), emissive: mix(primary, "#FFFFFF", 0.35) },
    Network: { base: primary, emissive: mix(primary, "#000000", 0.35) },
    Antenna: { base: "#F2B441", emissive: "#E39A1F" },
  };
}

/** Blend two #rrggbb colours; `t` is the share of `b`. */
export function mix(a: string, b: string, t: number): string {
  const pa = parse(a);
  const pb = parse(b);
  const out = pa.map((v, i) => Math.round(v + ((pb[i] ?? 0) - v) * t));
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function parse(hex: string): number[] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
}

/** The page's --primary as #rrggbb (any CSS colour syntax), or a fallback green. */
export function primaryHex(): string {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const ctx = c.getContext("2d");
    if (!ctx) return "#1F9D74";
    const css = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim();
    ctx.fillStyle = "#1F9D74";
    if (css) ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  } catch {
    return "#1F9D74";
  }
}

type Mat = {
  name: string;
  pbrMetallicRoughness: { setBaseColorFactor: (c: string) => void };
  setEmissiveFactor?: (c: string) => void;
};

/** Recolour a loaded model-viewer element; unknown materials are left as they are. */
export function applyArchyPalette(el: Element | null, primary = primaryHex()): void {
  const model = (el as unknown as { model?: { materials?: Mat[] } } | null)?.model;
  if (!model?.materials) return;
  const palette = archyPalette(primary);
  for (const m of model.materials) {
    const role = palette[m.name.split("|")[0]!.trim()];
    if (!role) continue;
    try {
      m.pbrMetallicRoughness.setBaseColorFactor(role.base);
      if (role.emissive) m.setEmissiveFactor?.(role.emissive);
    } catch {
      /* keep the original colour */
    }
  }
}
