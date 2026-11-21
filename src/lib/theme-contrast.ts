/** WCAG contrast for theme colour tokens written as oklch()/hex in the CSS files. */

function oklchToRgb(l: number, c: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  const lin = [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
  return lin.map((v) => Math.min(1, Math.max(0, v))) as [number, number, number];
}

/** Linear sRGB (0–1) for a CSS colour, or null when it is not a plain oklch()/hex value. */
export function parseColor(value: string): [number, number, number] | null {
  const v = value.trim();
  const ok =
    /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+%?))?\s*\)$/i.exec(v);
  if (ok) {
    if (ok[5] && parseFloat(ok[5]) < (ok[5].endsWith("%") ? 100 : 1)) return null;
    const l = parseFloat(ok[1]!) / (ok[2] ? 100 : 1);
    return oklchToRgb(l, parseFloat(ok[3]!), parseFloat(ok[4]!));
  }
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    const toLin = (x: number) => {
      const s = x / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return [toLin((n >> 16) & 255), toLin((n >> 8) & 255), toLin(n & 255)];
  }
  return null;
}

const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function contrast(a: string, b: string): number | null {
  const x = parseColor(a);
  const y = parseColor(b);
  if (!x || !y) return null;
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Every CSS rule that sets custom properties, with its selector and tokens. */
export function tokenBlocks(css: string): { selector: string; tokens: Record<string, string> }[] {
  const out: { selector: string; tokens: Record<string, string> }[] = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    const tokens: Record<string, string> = {};
    for (const d of m[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens[d[1]!] = d[2]!.trim();
    if (Object.keys(tokens).length) out.push({ selector: m[1]!.trim(), tokens });
  }
  return out;
}
