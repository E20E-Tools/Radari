import { PAGE, PdfDocument, textWidth, wrapText, type Rgb } from "./pdf-writer";
import { R_MAX, RING_OUTER, sectorStart } from "./radar-plot";
import { RINGS, type RingId } from "./radar-types";
import { RING_NAME, type QuarterlyReport } from "./quarterly-report";
import type { Briefing } from "./ai-tools";

/**
 * Renders a QuarterlyReport as an A4 PDF. Loaded only on demand (dynamic import) by the download
 * button and the scheduled job, so neither this file nor the writer is in the main bundle.
 */

const M = 48; // page margin
const CONTENT_W = PAGE.w - M * 2;
const BOTTOM = PAGE.h - 56;
const INK: Rgb = [0.12, 0.13, 0.16];
const MUTED: Rgb = [0.4, 0.42, 0.47];
const RULE: Rgb = [0.82, 0.84, 0.87];
const RING_RGB: Record<RingId, Rgb> = {
  adopt: [0.13, 0.55, 0.33],
  trial: [0.16, 0.42, 0.78],
  assess: [0.8, 0.55, 0.05],
  hold: [0.78, 0.2, 0.2],
};
const tint = (c: Rgb, t: number): Rgb => [
  c[0] + (1 - c[0]) * t,
  c[1] + (1 - c[1]) * t,
  c[2] + (1 - c[2]) * t,
];

interface Column {
  head: string;
  width: number; // fraction of the content width
}

class Layout {
  y = M;
  constructor(readonly pdf: PdfDocument) {
    pdf.addPage();
  }
  ensure(h: number) {
    if (this.y + h <= BOTTOM) return false;
    this.pdf.addPage();
    this.y = M;
    return true;
  }
  heading(s: string, note?: string) {
    this.ensure(48);
    this.y += 10;
    this.pdf.text(M, this.y, s, { size: 14, bold: true, color: INK });
    this.y += 20;
    if (note) this.paragraph(note, 8.5, MUTED);
    this.pdf.line(M, this.y, M + CONTENT_W, this.y, { stroke: RULE });
    this.y += 6;
  }
  paragraph(s: string, size = 10, color: Rgb = INK, indent = 0) {
    for (const line of wrapText(s, size, CONTENT_W - indent)) {
      this.ensure(size * 1.4);
      this.pdf.text(M + indent, this.y, line, { size, color });
      this.y += size * 1.4;
    }
  }
  bullets(xs: string[]) {
    for (const x of xs) {
      const lines = wrapText(x, 10, CONTENT_W - 14);
      this.ensure(lines.length * 14);
      this.pdf.text(M + 2, this.y, "•", { size: 10, color: MUTED });
      for (const line of lines) {
        this.pdf.text(M + 14, this.y, line, { size: 10, color: INK });
        this.y += 14;
      }
    }
  }
  empty(s: string) {
    this.paragraph(s, 10, MUTED);
  }
  table(cols: Column[], rows: string[][]) {
    const size = 9;
    const lh = size * 1.35;
    const widths = cols.map((c) => c.width * CONTENT_W);
    const head = () => {
      let x = M;
      this.pdf.rect(M, this.y - 2, CONTENT_W, lh + 4, { fill: [0.95, 0.96, 0.97] });
      cols.forEach((c, i) => {
        this.pdf.text(x + 3, this.y, c.head, { size, bold: true, color: INK });
        x += widths[i]!;
      });
      this.y += lh + 4;
    };
    head();
    for (const row of rows) {
      const cells = row.map((cell, i) => wrapText(cell, size, widths[i]! - 6));
      const h = Math.max(...cells.map((c) => c.length)) * lh + 4;
      if (this.ensure(h)) head();
      let x = M;
      cells.forEach((lines, i) => {
        lines.forEach((line, j) =>
          this.pdf.text(x + 3, this.y + j * lh, line, { size, color: INK }),
        );
        x += widths[i]!;
      });
      this.y += h;
      this.pdf.line(M, this.y - 2, M + CONTENT_W, this.y - 2, { stroke: RULE, width: 0.3 });
    }
    this.y += 4;
  }
}

/** Vector radar: ring bands, sector lines, quadrant names and one dot per technology. */
function drawRadar(l: Layout, r: QuarterlyReport) {
  const pdf = l.pdf;
  const size = 300;
  l.ensure(size + 40);
  const cx = M + CONTENT_W / 2;
  const cy = l.y + size / 2 + 14;
  const s = size / 2 / R_MAX;
  for (let i = RINGS.length - 1; i >= 0; i--) {
    const ring = RINGS[i]!;
    pdf.circle(cx, cy, RING_OUTER[i]! * s, {
      fill: tint(RING_RGB[ring], 0.9),
      stroke: RULE,
      width: 0.6,
    });
  }
  const n = Math.max(1, r.radar.categories.length);
  r.radar.categories.forEach((c, i) => {
    const a = (sectorStart(i, n) * Math.PI) / 180;
    pdf.line(cx, cy, cx + Math.cos(a) * R_MAX * s, cy + Math.sin(a) * R_MAX * s, {
      stroke: [0.7, 0.72, 0.76],
      width: 0.6,
    });
    const mid = ((sectorStart(i, n) + 180 / n) * Math.PI) / 180;
    const lx = cx + Math.cos(mid) * (R_MAX * s + 12);
    const ly = cy + Math.sin(mid) * (R_MAX * s + 12);
    const name = c.name.length > 28 ? `${c.name.slice(0, 27)}…` : c.name;
    const w = textWidth(name, 9, true);
    const x = Math.cos(mid) < -0.2 ? lx - w : Math.cos(mid) > 0.2 ? lx : lx - w / 2;
    pdf.text(Math.max(4, Math.min(PAGE.w - w - 4, x)), ly - 5, name, {
      size: 9,
      bold: true,
      color: INK,
    });
  });
  for (const b of r.radar.blips) {
    const ring = RINGS.includes(b.ring) ? b.ring : "hold";
    pdf.circle(cx + b.x * s, cy + b.y * s, 2.6, {
      fill: RING_RGB[ring],
      stroke: [1, 1, 1],
      width: 0.4,
    });
  }
  l.y = cy + size / 2 + 22;
  // Legend
  let x = M;
  for (const ring of RINGS) {
    pdf.circle(x + 4, l.y + 4, 3.5, { fill: RING_RGB[ring] });
    const label = `${RING_NAME[ring]} (${r.totals.byRing[ring]})`;
    pdf.text(x + 12, l.y, label, { size: 9, color: INK });
    x += 22 + textWidth(label, 9);
  }
  l.y += 20;
}

export interface QuarterlyPdfOptions {
  siteName?: string;
  /** Optional AI executive briefing, printed in its own clearly labelled section. */
  briefing?: Briefing | null;
}

export function renderQuarterlyReportPdf(
  r: QuarterlyReport,
  o: QuarterlyPdfOptions = {},
): Uint8Array {
  const title = `Technology Radar — quarterly management report, ${r.label}`;
  const pdf = new PdfDocument(title);
  const l = new Layout(pdf);
  pdf.text(M, l.y, o.siteName?.trim() || "Technology Radar", { size: 10, color: MUTED });
  l.y += 16;
  pdf.text(M, l.y, `Quarterly management report — ${r.label}`, {
    size: 20,
    bold: true,
    color: INK,
  });
  l.y += 28;
  l.paragraph(
    `Period ${r.since} to ${r.until} (exclusive). Overdue reviews and risks are measured on ${r.asOf}. Generated ${r.generatedAt.slice(0, 16).replace("T", " ")} UTC.`,
    9,
    MUTED,
  );
  l.y += 6;
  if (r.historicalRisk)
    l.paragraph("Historical risk scores exclude ownership and dependency factors.", 9, MUTED);
  if (r.undatedTechnologies > 0)
    l.paragraph(
      `Dated history or a creation event in this quarter was unavailable for ${r.undatedTechnologies} technologies in this snapshot.`,
      9,
      MUTED,
    );
  const stats: [string, number][] = [
    ["Technologies", r.totals.technologies],
    ["Ring movements", r.movements.length],
    ["New", r.added.length],
    ["Retired", r.retired.length],
    ["Decisions", r.decisions.length],
    ["Overdue reviews", r.overdue.length],
  ];
  const sw = CONTENT_W / stats.length;
  stats.forEach(([k, v], i) => {
    const x = M + i * sw;
    pdf.rect(x + 2, l.y, sw - 4, 44, { fill: [0.96, 0.97, 0.98], stroke: RULE });
    pdf.text(x + 8, l.y + 6, String(v), { size: 16, bold: true, color: INK });
    pdf.text(x + 8, l.y + 28, k, { size: 8, color: MUTED });
  });
  l.y += 56;
  drawRadar(l, r);

  l.heading("Ring movements");
  if (!r.movements.length) l.empty("No ring changes this quarter.");
  else
    l.table(
      [
        { head: "Technology", width: 0.4 },
        { head: "From", width: 0.17 },
        { head: "To", width: 0.17 },
        { head: "Direction", width: 0.13 },
        { head: "Date", width: 0.13 },
      ],
      r.movements.map((m) => [
        m.name,
        RING_NAME[m.from],
        RING_NAME[m.to],
        m.towardAdopt ? "Moved in" : "Moved out",
        m.date,
      ]),
    );

  l.heading("New technologies");
  if (!r.added.length) l.empty("No technologies were added this quarter.");
  else
    l.table(
      [
        { head: "Technology", width: 0.6 },
        { head: "Ring", width: 0.2 },
        { head: "Added", width: 0.2 },
      ],
      r.added.map((a) => [a.name, a.ring ? RING_NAME[a.ring] : "—", a.date]),
    );

  l.heading("Retired technologies", "Removed from the radar during the quarter.");
  if (!r.retired.length) l.empty("No technologies were retired this quarter.");
  else
    l.table(
      [
        { head: "Technology", width: 0.6 },
        { head: "Last ring", width: 0.2 },
        { head: "Removed", width: 0.2 },
      ],
      r.retired.map((a) => [a.name, a.ring ? RING_NAME[a.ring] : "—", a.date]),
    );

  l.heading("Committee decisions");
  if (!r.decisions.length) l.empty("The committee recorded no final decisions this quarter.");
  else
    l.table(
      [
        { head: "Date", width: 0.13 },
        { head: "Item", width: 0.3 },
        { head: "Outcome", width: 0.15 },
        { head: "Decision", width: 0.42 },
      ],
      r.decisions.map((d) => [d.date, d.title, d.outcome, d.decision]),
    );

  l.heading("Overdue reviews", `Review date before ${r.asOf}.`);
  if (!r.overdue.length) l.empty("No reviews were overdue.");
  else
    l.table(
      [
        { head: "Technology", width: 0.6 },
        { head: "Ring", width: 0.2 },
        { head: "Review due", width: 0.2 },
      ],
      r.overdue.map((x) => [x.name, RING_NAME[x.ring] ?? x.ring, x.due]),
    );

  l.heading(
    "Top risks",
    "The radar's risk score: Hold, security status, overdue or missing review, no owner, dependents and licence.",
  );
  if (!r.risks.length) l.empty("No technology currently scores any risk.");
  else
    l.table(
      [
        { head: "Technology", width: 0.3 },
        { head: "Ring", width: 0.12 },
        { head: "Score", width: 0.1 },
        { head: "Why", width: 0.48 },
      ],
      r.risks.map((x) => [
        x.name,
        RING_NAME[x.ring] ?? x.ring,
        `${x.score} (${x.level})`,
        x.factors.join("; "),
      ]),
    );

  const b = o.briefing;
  if (b) {
    l.heading(
      "AI executive briefing (AI-generated)",
      "Drafted by the radar's AI assistant from the facts above. It is advisory, was not reviewed by the committee and may contain mistakes; check it before relying on it.",
    );
    if (b.headline) l.paragraph(b.headline, 10.5, INK);
    l.y += 4;
    for (const [h, xs] of [
      ["Highlights", b.highlights],
      ["Ring changes", b.changes],
      ["Committee decisions", b.decisions],
      ["Needs attention", b.risks],
      ["Recommended next steps", b.next],
    ] as [string, string[]][]) {
      if (!xs?.length) continue;
      l.ensure(30);
      pdf.text(M, l.y, h, { size: 10, bold: true, color: INK });
      l.y += 15;
      l.bullets(xs);
      l.y += 4;
    }
  }

  const total = pdf.pageCount;
  for (let p = 0; p < total; p++) {
    pdf.text(M, PAGE.h - 36, title, { size: 7.5, color: MUTED, page: p });
    const label = `Page ${p + 1} of ${total}`;
    pdf.text(PAGE.w - M - textWidth(label, 7.5), PAGE.h - 36, label, {
      size: 7.5,
      color: MUTED,
      page: p,
    });
  }
  return pdf.toBytes(new Date(r.generatedAt));
}

/** Base64 for email attachments (works in the browser and on the server). */
export function pdfBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
