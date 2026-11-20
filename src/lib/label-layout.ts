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

export function layoutLabels(items: LabelInput[], markerR = 8): LabelPlacement[] {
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
    const w = Math.max(1, b.text.length) * CHAR_W;
    const pref: "start" | "end" = b.x >= 0 ? "start" : "end";
    const other = pref === "start" ? "end" : "start";
    const tries: Array<["start" | "end", number]> = [
      [pref, 0],
      [pref, -9],
      [pref, 9],
      [other, 0],
      [pref, -18],
      [pref, 18],
      [other, -9],
      [other, 9],
    ];
    let done: LabelPlacement | null = null;
    for (const [anchor, dy] of tries) {
      const dx = anchor === "start" ? 11 : -11;
      const x1 = anchor === "start" ? b.x + dx : b.x + dx - w;
      const box = { x1, y1: b.y + dy - H / 2, x2: x1 + w, y2: b.y + dy + H / 2 };
      if (!placed.some((p) => hit(p, box))) {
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
