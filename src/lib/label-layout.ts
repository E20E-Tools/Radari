/** Places blip name labels so they don't overlap; labels that cannot fit are hidden (number + tooltip remain). */
export interface LabelInput {
  id: string;
  x: number;
  y: number;
  text: string;
}
export interface LabelPlacement {
  id: string;
  dx: number;
  dy: number;
  anchor: "start" | "end";
  visible: boolean;
}

const CHAR_W = 4.6; // approx width of a 9px glyph in SVG units
const H = 10;

type Box = { x1: number; y1: number; x2: number; y2: number };
const hit = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** Base label size in SVG units (matches the chart's 9-unit name labels). */
export const LABEL_UNITS = 9;

/**
 * Text size factor that keeps radar text at least `minPx` on screen.
 * `pxPerUnit` is rendered width / viewBox width; 1 means no enlargement is needed. Capped so small
 * radars do not turn into a wall of text (labels that no longer fit are hidden by layoutLabels).
 * 2.6 still reaches 11px on a ~300px-wide radar (a phone card with padding).
 */
export function radarTextScale(pxPerUnit: number, base = LABEL_UNITS, minPx = 11, max = 2.6) {
  if (!(pxPerUnit > 0)) return 1;
  return Math.min(max, Math.max(1, minPx / (base * pxPerUnit)));
}

/** Area labels must stay inside (SVG units), so enlarged names are never cut off at the edge. */
export interface LabelBounds {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function layoutLabels(
  items: LabelInput[],
  markerR = 8,
  k = 1,
  bounds?: LabelBounds,
): LabelPlacement[] {
  const placed: Box[] = items.map((b) => ({
    x1: b.x - markerR,
    y1: b.y - markerR,
    x2: b.x + markerR,
    y2: b.y + markerR,
  }));
  const out: LabelPlacement[] = [];
  // Outer blips first: they have the most free space.
  const order = [...items].sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y));
  for (const b of order) {
    const w = Math.max(1, b.text.length) * CHAR_W * k;
    const h = H * k;
    const pref: "start" | "end" = b.x >= 0 ? "start" : "end";
    const other = pref === "start" ? "end" : "start";
    const tries: Array<["start" | "end", number]> = [
      [pref, 0],
      [pref, -9 * k],
      [pref, 9 * k],
      [other, 0],
      [pref, -18 * k],
      [pref, 18 * k],
      [other, -9 * k],
      [other, 9 * k],
    ];
    let done: LabelPlacement | null = null;
    for (const [anchor, dy] of tries) {
      const dx = anchor === "start" ? 11 : -11;
      const x1 = anchor === "start" ? b.x + dx : b.x + dx - w;
      const box = { x1, y1: b.y + dy - h / 2, x2: x1 + w, y2: b.y + dy + h / 2 };
      // Edge check with 25% extra width: wide theme fonts (e.g. Alexandria, ~0.57em per glyph) run
      // longer than CHAR_W, and a label cut at the chart edge is worse than one hidden.
      const edgeW = w * 1.25;
      const ex1 = anchor === "start" ? x1 : x1 + w - edgeW;
      const inside =
        !bounds ||
        (ex1 >= bounds.x1 &&
          ex1 + edgeW <= bounds.x2 &&
          box.y1 >= bounds.y1 &&
          box.y2 <= bounds.y2);
      if (inside && !placed.some((p) => hit(p, box))) {
        placed.push(box);
        done = { id: b.id, dx, dy, anchor, visible: true };
        break;
      }
    }
    out.push(
      done ?? { id: b.id, dx: pref === "start" ? 11 : -11, dy: 0, anchor: pref, visible: false },
    );
  }
  return out;
}
