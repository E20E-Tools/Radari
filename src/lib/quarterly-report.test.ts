import { describe, expect, test } from "bun:test";
import {
  buildQuarterlyReport,
  dayOf,
  previousQuarter,
  quarterlyReportText,
  reportFileName,
  reportPeriod,
  reportQuarters,
} from "./quarterly-report";
import { renderQuarterlyReportPdf } from "./quarterly-report-pdf";
import { textWidth, toWinAnsi, wrapText } from "./pdf-writer";
import type { RadarItem } from "./radar-types";

const base = { status: "no-change", tags: [], description: "", rationale: "" } as const;
const items = [
  {
    ...base,
    id: "k8s",
    name: "Kubernetes",
    quadrant: "platforms",
    ring: "adopt",
    history: [
      { date: "2025-01-10", ring: "trial", note: "" },
      { date: "2026-08", ring: "adopt", note: "proven" },
    ],
    nextReviewDate: "2026-09-01",
    license: "Opensource",
    techChampion: "Ops",
  },
  {
    ...base,
    id: "jq",
    name: "jQuery",
    quadrant: "langs",
    ring: "hold",
    history: [
      { date: "2024-02-01", ring: "adopt", note: "" },
      { date: "2026-07-15", ring: "hold", note: "" },
    ],
    securityStatus: "Not approved",
  },
  {
    ...base,
    id: "bun",
    name: "Bun",
    quadrant: "langs",
    ring: "assess",
    history: [{ date: "2026-09-20", ring: "assess", note: "" }],
    nextReviewDate: "2027-01-01",
    license: "Opensource",
  },
] as RadarItem[];
const categories = [
  { id: "platforms", name: "Platforms" },
  { id: "langs", name: "Languages & frameworks" },
];

test("counts snapshot technologies with no dated history or creation in the report period", () => {
  const report = buildQuarterlyReport({
    period: "2026-Q3",
    items: [items[0], { ...items[1], history: [] }, { ...items[2], history: [] }],
    categories,
    changeEvents: [
      { item_id: "bun", operation: "create", created_at: "2026-08-03", after: { ring: "assess" } },
    ],
    now: new Date("2026-09-20T00:00:00Z"),
  });
  expect(report.undatedTechnologies).toBe(1);
});

describe("quarterly report model", () => {
  const r = buildQuarterlyReport({
    period: "2026-Q3",
    items,
    categories,
    stewardship: [{ item_id: "jq", owner_team: "", dependencies: [], relations: [] }],
    changeEvents: [
      {
        item_id: "old",
        operation: "delete",
        created_at: "2026-08-03T10:00:00Z",
        before: { name: "Grunt", ring: "hold" },
      },
      {
        item_id: "bun",
        operation: "create",
        created_at: "2026-09-19T09:00:00Z",
        after: { name: "Bun" },
      },
      {
        item_id: "x",
        operation: "delete",
        created_at: "2026-10-02T00:00:00Z",
        before: { name: "Later" },
      },
      {
        item_id: "k8s",
        operation: "delete",
        created_at: "2026-07-02T00:00:00Z",
        before: { name: "Kubernetes" },
      },
    ],
    decisions: [
      {
        title: "Adopt Kubernetes",
        outcome: "approved",
        decision: "Default platform",
        decided_at: "2026-08-02T08:00:00Z",
      },
      { title: "Earlier", outcome: "approved", decided_at: "2026-06-30T23:00:00Z" },
    ],
    now: new Date("2026-11-26T10:00:00Z"),
  });

  test("period, movements (month-only dates count), new and retired", () => {
    expect(reportPeriod("2026-Q4")).toEqual({
      since: "2026-10-01",
      until: "2027-01-01",
      label: "Q4 2026",
    });
    expect(r).toMatchObject({
      label: "Q3 2026",
      since: "2026-07-01",
      until: "2026-10-01",
      asOf: "2026-09-30",
    });
    expect(r.movements.map((m) => [m.name, m.from, m.to, m.towardAdopt])).toEqual([
      ["jQuery", "adopt", "hold", false],
      ["Kubernetes", "trial", "adopt", true],
    ]);
    expect(r.added).toEqual([{ name: "Bun", ring: "assess", date: "2026-09-19" }]);
    // Deleted and restored (still on the radar) is not retired; outside the quarter is ignored.
    expect(r.retired).toEqual([{ name: "Grunt", ring: "hold", date: "2026-08-03" }]);
    expect(r.decisions.map((d) => d.title)).toEqual(["Adopt Kubernetes"]);
  });

  test("overdue reviews and top risks are measured at the quarter's end", () => {
    expect(r.overdue).toEqual([{ name: "Kubernetes", ring: "adopt", due: "2026-09-01" }]);
    expect(r.risks[0]).toMatchObject({ name: "jQuery", level: "high" });
    expect(r.risks[0]!.factors).toContain("Security not approved");
    expect(r.totals).toEqual({
      technologies: 3,
      byRing: { adopt: 1, trial: 0, assess: 1, hold: 1 },
    });
    expect(r.radar.blips).toHaveLength(3);
  });

  test("email text, file name and quarter helpers", () => {
    const m = quarterlyReportText(r, "https://radar.example");
    expect(m.subject).toBe("Technology Radar: quarterly report (Q3 2026)");
    expect(m.text).toContain("Ring movements: 2");
    expect(m.text).toContain("attached as a PDF");
    expect(reportFileName(r)).toBe("technology-radar-quarterly-report-2026-q3.pdf");
    expect(previousQuarter(new Date("2026-01-05T00:00:00Z"))).toBe("2025-Q4");
    expect(reportQuarters(new Date("2026-11-26T00:00:00Z")).slice(0, 2)).toEqual([
      "2026-Q4",
      "2026-Q3",
    ]);
    expect(dayOf("2026-07")).toBe("2026-07-01");
    expect(dayOf("soon")).toBeNull();
  });

  test("renders a well-formed PDF with every section and a labelled AI part", () => {
    const bytes = renderQuarterlyReportPdf(r, {
      briefing: {
        headline: "Steady quarter",
        highlights: ["Kubernetes adopted"],
        changes: [],
        decisions: [],
        risks: [],
        next: [],
      },
    });
    const s = new TextDecoder("latin1").decode(bytes);
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    for (const h of [
      "Ring movements",
      "New technologies",
      "Retired technologies",
      "Committee decisions",
      "Overdue reviews",
      "Top risks",
    ])
      expect(s).toContain(`(${h})`);
    expect(s).toContain(String.raw`(AI executive briefing \(AI-generated\))`);
    // xref offsets point at the objects they name.
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    const entries = s
      .slice(xref)
      .split("\n")
      .slice(3)
      .filter((l) => / n $/.test(l));
    entries.forEach((e, i) =>
      expect(s.slice(Number(e.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true),
    );
    const plain = new TextDecoder("latin1").decode(renderQuarterlyReportPdf(r));
    expect(plain).not.toContain("AI-generated");
  });

  test("PDF text is WinAnsi-safe and wraps to width", () => {
    expect(toWinAnsi("a—b → c ✓ 中")).toBe("a\x97b -> c v ?");
    expect(textWidth("AAAA", 10)).toBeCloseTo(26.68, 1);
    for (const line of wrapText("word ".repeat(60) + "x".repeat(200), 9, 120))
      expect(textWidth(line, 9)).toBeLessThanOrEqual(120);
  });
});
