/**
 * Minimal PDF 1.4 writer: A4 pages, the built-in Helvetica fonts (WinAnsi), text, lines,
 * rectangles and circles. No dependencies and no DOM, so the same code runs in the browser (loaded
 * on demand) and in the scheduled server job. Coordinates are top-left based, in points.
 */

export type Rgb = readonly [number, number, number];
export const PAGE = { w: 595.28, h: 841.89 };

// Standard Helvetica / Helvetica-Bold advance widths (1/1000 em) for ASCII 32–126.
const HELV =
  "278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584";
const HELV_BOLD =
  "278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584";
const W = { regular: HELV.split(",").map(Number), bold: HELV_BOLD.split(",").map(Number) };

// Unicode → WinAnsi (cp1252) for the characters outside Latin-1 that reports use.
const WIN: Record<string, number> = {
  "€": 0x80,
  "‚": 0x82,
  "„": 0x84,
  "…": 0x85,
  "‘": 0x91,
  "’": 0x92,
  "“": 0x93,
  "”": 0x94,
  "•": 0x95,
  "–": 0x96,
  "—": 0x97,
  "™": 0x99,
};
const WIN_WIDTH: Record<number, number> = {
  0x85: 1000,
  0x95: 350,
  0x96: 556,
  0x97: 1000,
  0xb7: 278,
};
const SUBSTITUTE: Record<string, string> = { "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "✓": "v" };

/** Text as WinAnsi byte-characters; anything else becomes "?" (never raw bytes). */
export function toWinAnsi(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC")) {
    if (SUBSTITUTE[ch]) {
      out += SUBSTITUTE[ch];
      continue;
    }
    const c = ch.codePointAt(0)!;
    if (c === 9 || c === 10 || c === 13) out += " ";
    else if (c >= 32 && c < 127) out += ch;
    else if (WIN[ch] !== undefined) out += String.fromCharCode(WIN[ch]);
    else if (c >= 0xa0 && c <= 0xff) out += ch;
    else out += "?";
  }
  return out;
}

export function textWidth(s: string, size: number, bold = false): number {
  const table = bold ? W.bold : W.regular;
  let units = 0;
  for (const ch of toWinAnsi(s)) {
    const c = ch.charCodeAt(0);
    units += c >= 32 && c < 127 ? table[c - 32]! : (WIN_WIDTH[c] ?? 556);
  }
  return (units * size) / 1000;
}

/** Greedy word wrap to `max` points; long words are split. Explicit newlines start new lines. */
export function wrapText(s: string, size: number, max: number, bold = false): string[] {
  const out: string[] = [];
  for (const para of s.split(/\r?\n/)) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, size, bold) <= max) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      let rest = word;
      while (textWidth(rest, size, bold) > max && rest.length > 1) {
        let cut = rest.length - 1;
        while (cut > 1 && textWidth(rest.slice(0, cut), size, bold) > max) cut -= 1;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

const esc = (s: string) => toWinAnsi(s).replace(/[\\()]/g, (m) => `\\${m}`);
const num = (n: number) => (Math.round(n * 100) / 100).toString();
const rgb = (c: Rgb) => c.map((v) => num(Math.max(0, Math.min(1, v)))).join(" ");

export interface DrawStyle {
  fill?: Rgb;
  stroke?: Rgb;
  width?: number;
}

export class PdfDocument {
  private pages: string[][] = [];
  constructor(private readonly title: string) {}

  get pageCount() {
    return this.pages.length;
  }

  addPage(): number {
    this.pages.push([]);
    return this.pages.length - 1;
  }

  private ops(page?: number) {
    const p = this.pages[page ?? this.pages.length - 1];
    if (!p) throw new Error("pdf_no_page");
    return p;
  }

  text(
    x: number,
    y: number,
    s: string,
    o: { size?: number; bold?: boolean; color?: Rgb; page?: number } = {},
  ) {
    const size = o.size ?? 10;
    // y is the top of the line box; PDF places text on its baseline.
    const base = PAGE.h - y - size * 0.8;
    this.ops(o.page).push(
      `BT ${rgb(o.color ?? [0, 0, 0])} rg /${o.bold ? "F2" : "F1"} ${num(size)} Tf ${num(x)} ${num(base)} Td (${esc(s)}) Tj ET`,
    );
  }

  line(x1: number, y1: number, x2: number, y2: number, o: DrawStyle = {}) {
    this.ops().push(
      `${num(o.width ?? 0.5)} w ${rgb(o.stroke ?? [0, 0, 0])} RG ${num(x1)} ${num(PAGE.h - y1)} m ${num(x2)} ${num(PAGE.h - y2)} l S`,
    );
  }

  rect(x: number, y: number, w: number, h: number, o: DrawStyle = {}) {
    this.ops().push(
      `${this.paint(o)} ${num(x)} ${num(PAGE.h - y - h)} ${num(w)} ${num(h)} re ${this.op(o)}`,
    );
  }

  circle(cx: number, cy: number, r: number, o: DrawStyle = {}) {
    const k = 0.5523 * r;
    const y = PAGE.h - cy;
    const p = [
      `${num(cx + r)} ${num(y)} m`,
      `${num(cx + r)} ${num(y + k)} ${num(cx + k)} ${num(y + r)} ${num(cx)} ${num(y + r)} c`,
      `${num(cx - k)} ${num(y + r)} ${num(cx - r)} ${num(y + k)} ${num(cx - r)} ${num(y)} c`,
      `${num(cx - r)} ${num(y - k)} ${num(cx - k)} ${num(y - r)} ${num(cx)} ${num(y - r)} c`,
      `${num(cx + k)} ${num(y - r)} ${num(cx + r)} ${num(y - k)} ${num(cx + r)} ${num(y)} c`,
    ];
    this.ops().push(`${this.paint(o)} ${p.join(" ")} ${this.op(o)}`);
  }

  private paint(o: DrawStyle) {
    return [
      `${num(o.width ?? 0.5)} w`,
      o.fill ? `${rgb(o.fill)} rg` : "",
      o.stroke ? `${rgb(o.stroke)} RG` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  private op(o: DrawStyle) {
    return o.fill && o.stroke ? "B" : o.fill ? "f" : "S";
  }

  /** The finished file. Every character is one byte (WinAnsi), so offsets are string offsets. */
  toBytes(now: Date = new Date()): Uint8Array {
    const objs: string[] = [];
    const add = (body: string) => {
      objs.push(body);
      return objs.length;
    };
    const catalog = add("");
    const pagesRef = add("");
    const f1 = add(
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    );
    const f2 = add(
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    );
    const d = now.toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const info = add(
      `<< /Title (${esc(this.title)}) /Producer (Technology Radar) /CreationDate (D:${d}Z) >>`,
    );
    const kids: number[] = [];
    for (const ops of this.pages.length ? this.pages : [[]]) {
      const stream = ops.join("\n");
      const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      kids.push(
        add(
          `<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${num(PAGE.w)} ${num(PAGE.h)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`,
        ),
      );
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesRef} 0 R >>`;
    objs[pagesRef - 1] =
      `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    objs.forEach((body, i) => {
      offsets.push(out.length);
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return bytes;
  }
}
