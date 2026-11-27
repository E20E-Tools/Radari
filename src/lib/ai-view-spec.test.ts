import { describe, expect, test } from "bun:test";
import { validateJson } from "./http-guard";
import type { Category, RadarItem } from "./radar-types";
import {
  LIMITS,
  VIEW_SPEC_SCHEMA,
  describeBlock,
  guessViewKind,
  parseViewSpec,
  runViewSpec,
  viewInstructions,
  viewReportTables,
  type ViewSpec,
} from "./ai-view-spec";

const cats: Category[] = [
  { id: "tools", name: "Tools" },
  { id: "platforms", name: "Platforms" },
] as Category[];
const item = (p: Partial<RadarItem> & { name: string }): RadarItem =>
  ({
    id: p.name.toLowerCase(),
    quadrant: "tools",
    ring: "adopt",
    status: "no-change",
    tags: [],
    description: "",
    rationale: "",
    history: [],
    ...p,
  }) as RadarItem;
const items: RadarItem[] = [
  item({
    name: "Kubernetes",
    ring: "adopt",
    tags: ["containers"],
    teamsUsing: "Payments, Search",
    nextReviewDate: "2026-10-01",
    documentationUrl: "https://k8s.io",
    history: [
      { date: "2025-03-02", ring: "trial", note: "Pilot" },
      { date: "2026-02-10", ring: "adopt", note: "Default" },
    ] as RadarItem["history"],
  }),
  item({ name: "Terraform", ring: "trial", teamsUsing: "Payments", nextReviewDate: "2027-01-15" }),
  item({
    name: "Jenkins",
    quadrant: "platforms",
    ring: "hold",
    recommendedAlternative: "GitHub Actions",
    teamsUsing: "Legacy",
    history: [{ date: "2026-11-01", ring: "hold", note: "Retire" }] as RadarItem["history"],
  }),
];
const TODAY = "2026-11-27";
const block = (b: Record<string, unknown>) => ({
  title: "Block",
  source: "technologies",
  display: "table",
  filters: [],
  columns: [],
  groupBy: [],
  dateBucket: "none",
  sort: "value_desc",
  limit: 100,
  ...b,
});
const spec = (blocks: unknown[], kind: "report" | "dashboard" = "report") => ({
  version: 1,
  kind,
  title: "My view",
  description: "",
  blocks,
});
const ok = (raw: unknown, kind?: "report" | "dashboard"): ViewSpec => {
  const r = parseViewSpec(raw, kind);
  if (!r.ok) throw new Error(r.error);
  return r.spec;
};

describe("validation", () => {
  test("a complete spec matches the AI reply schema and parses", () => {
    const raw = spec([
      block({ filters: [{ field: "ring", op: "eq", value: "hold", values: [], days: 0 }] }),
    ]);
    expect(validateJson(raw, VIEW_SPEC_SCHEMA)).toBeNull();
    expect(ok(raw).blocks).toHaveLength(1);
  });
  test("unknown fields, sources, ops and extra keys are refused (no SQL, no code)", () => {
    for (const bad of [
      spec([block({ source: "auth.users" })]),
      spec([block({ filters: [{ field: "ring", op: "raw_sql", value: "1=1" }] })]),
      spec([block({ sql: "select * from user_roles" })]),
      { ...spec([block({})]), version: 2 },
      "select 1",
      null,
    ])
      expect(parseViewSpec(bad).ok).toBe(false);
  });
  test("a block that breaks a rule is dropped with its reason; all-broken is refused", () => {
    const r = parseViewSpec(
      spec([
        block({ title: "Good" }),
        block({ title: "Bad", source: "history", columns: ["teams"] }),
        block({ title: "Pie", display: "pie", groupBy: ["ring", "quadrant"] }),
      ]),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.spec.blocks.map((b) => b.title)).toEqual(["Good"]);
      expect(r.dropped).toHaveLength(2);
      expect(r.dropped[0]).toContain("Bad");
    }
    const none = parseViewSpec(spec([block({ display: "bar" })]));
    expect(none.ok).toBe(false);
  });
  test("operator must fit the field type and carry its value", () => {
    const bad = [
      { field: "nextReviewDate", op: "contains", value: "2026" },
      { field: "nextReviewDate", op: "before", value: "next week" },
      { field: "lastMoved", op: "last_days", days: 0 },
      { field: "ring", op: "in", values: [] },
      { field: "hasAdr", op: "eq", value: "maybe" },
      { field: "name", op: "eq", value: "" },
    ];
    for (const f of bad) expect(parseViewSpec(spec([block({ filters: [f] })])).ok).toBe(false);
  });
  test("description cannot be grouped; charts need the right number of groupings", () => {
    expect(parseViewSpec(spec([block({ groupBy: ["description"] })])).ok).toBe(false);
    expect(parseViewSpec(spec([block({ display: "stacked_bar", groupBy: ["ring"] })])).ok).toBe(
      false,
    );
    expect(parseViewSpec(spec([block({ display: "kpi", groupBy: ["ring"] })])).ok).toBe(false);
    expect(parseViewSpec(spec([block({ dateBucket: "month", groupBy: ["ring"] })])).ok).toBe(false);
  });
  test("kind must match the screen; block counts are capped per kind", () => {
    expect(parseViewSpec(spec([block({})], "report"), "dashboard").ok).toBe(false);
    const many = Array.from({ length: 6 }, (_, i) => block({ title: `B${i}` }));
    const r = parseViewSpec(spec(many, "report"));
    expect(r.ok && r.spec.blocks.length).toBe(LIMITS.blocks.report);
    expect(r.ok && r.dropped.some((d) => d.includes("first 4"))).toBe(true);
    expect(parseViewSpec(spec([...many, block({})], "dashboard")).ok).toBe(false);
  });
  test("unknown columns are left out and reported, never shown", () => {
    const r = parseViewSpec(spec([block({ columns: ["name", "email", "owner"] })]));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.spec.blocks[0].columns).toEqual(["name"]);
      expect(r.dropped.join(" ")).toContain("email, owner");
    }
    expect(parseViewSpec(spec([block({ columns: ["email"], display: "bar" })])).ok).toBe(false);
  });
  test("AI slips are tidied: over-long text cut, numbers clamped, nulls take defaults", () => {
    const r = parseViewSpec({
      ...spec([
        block({
          title: "t".repeat(300),
          limit: 100000,
          sort: null,
          filters: [
            { field: "nextReviewDate", op: "next_days", value: null, values: null, days: 99999 },
          ],
        }),
      ]),
      title: "x".repeat(200),
      description: null,
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.spec.title).toHaveLength(LIMITS.title);
      expect(r.spec.blocks[0].title).toHaveLength(LIMITS.title);
      expect(r.spec.blocks[0].limit).toBe(LIMITS.rows);
      expect(r.spec.blocks[0].sort).toBe("value_desc");
      expect(r.spec.blocks[0].filters[0].days).toBe(LIMITS.days);
    }
    // 0 means "not set" to the model, so the default row limit applies.
    expect(ok(spec([block({ limit: 0 })])).blocks[0].limit).toBe(100);
    expect(ok(spec([block({ limit: 2.4 })])).blocks[0].limit).toBe(2);
  });
  test("one malformed block is dropped with where it failed; the rest still build", () => {
    const r = parseViewSpec(
      spec([block({ title: "Good" }), block({ title: "Odd", display: "gauge" })]),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.spec.blocks.map((b) => b.title)).toEqual(["Good"]);
      expect(r.dropped[0]).toContain("Odd");
      expect(r.dropped[0]).toContain("display");
    }
    const bad = parseViewSpec({ ...spec([block({})]), kind: "page" });
    expect(!bad.ok && bad.error).toContain("kind");
  });
});

describe("execution", () => {
  test("filters on category, multi-value and text fields", () => {
    const s = ok(
      spec([
        block({
          columns: ["name", "recommendedAlternative"],
          filters: [{ field: "ring", op: "eq", value: "HOLD" }],
        }),
        block({ filters: [{ field: "teams", op: "eq", value: "payments" }] }),
        block({ filters: [{ field: "name", op: "contains", value: "form" }] }),
        block({ filters: [{ field: "ring", op: "in", values: ["adopt", "trial"] }] }),
      ]),
    );
    const r = runViewSpec(s, items, cats, TODAY);
    expect(r.blocks[0]!.table).toEqual({
      name: "Block",
      headers: ["Technology", "Recommended alternative"],
      rows: [["Jenkins", "GitHub Actions"]],
    });
    expect(r.blocks[1]!.table.rows.map((x) => x[0])).toEqual(["Kubernetes", "Terraform"]);
    expect(r.blocks[2]!.table.rows.map((x) => x[0])).toEqual(["Terraform"]);
    expect(r.blocks[3]!.total).toBe(2);
  });
  test("date filters are relative to today", () => {
    const s = ok(
      spec(
        [
          block({ display: "kpi", filters: [{ field: "nextReviewDate", op: "overdue" }] }),
          block({
            display: "kpi",
            filters: [{ field: "nextReviewDate", op: "next_days", days: 60 }],
          }),
          block({ display: "kpi", filters: [{ field: "nextReviewDate", op: "empty" }] }),
          block({
            source: "history",
            display: "kpi",
            filters: [{ field: "date", op: "last_days", days: 30 }],
          }),
          block({
            display: "kpi",
            filters: [{ field: "hasDocumentation", op: "eq", value: "true" }],
          }),
        ],
        "dashboard",
      ),
    );
    expect(runViewSpec(s, items, cats, TODAY).blocks.map((b) => b.total)).toEqual([1, 1, 1, 1, 1]);
  });
  test("grouped counts: rings in ring order, multi-value fields counted per value", () => {
    const s = ok(
      spec(
        [
          block({ display: "bar", groupBy: ["ring"], sort: "label_asc" }),
          block({ display: "bar", groupBy: ["teams"] }),
          block({ display: "stacked_bar", groupBy: ["quadrant", "ring"], sort: "label_asc" }),
        ],
        "dashboard",
      ),
    );
    const [rings, teams, stacked] = runViewSpec(s, items, cats, TODAY).blocks;
    expect(rings!.points.map((p) => p.label)).toEqual(["adopt", "trial", "hold"]);
    expect(teams!.points[0]).toEqual({ label: "Payments", values: [2] });
    expect(stacked!.series).toEqual(["adopt", "trial", "hold"]);
    expect(stacked!.table.headers).toEqual(["Quadrant", "adopt", "trial", "hold", "Total"]);
    expect(stacked!.table.rows).toEqual([
      ["Platforms", 0, 0, 1, 1],
      ["Tools", 1, 1, 0, 2],
    ]);
  });
  test("date grouping buckets by month/quarter/year and lists in time order", () => {
    const s = ok(
      spec(
        [block({ source: "history", display: "line", groupBy: ["date"], dateBucket: "year" })],
        "dashboard",
      ),
    );
    const b = runViewSpec(s, items, cats, TODAY).blocks[0]!;
    expect(b.points).toEqual([
      { label: "2025", values: [1] },
      { label: "2026", values: [2] },
    ]);
    const q = ok(spec([block({ source: "history", groupBy: ["date"], dateBucket: "quarter" })]));
    expect(runViewSpec(q, items, cats, TODAY).blocks[0]!.table.rows.map((r) => r[0])).toEqual([
      "2025-Q1",
      "2026-Q1",
      "2026-Q4",
    ]);
  });
  test("limits truncate and say so; empty results stay empty", () => {
    const s = ok(
      spec([block({ limit: 1 }), block({ filters: [{ field: "name", op: "eq", value: "nope" }] })]),
    );
    const [a, b] = runViewSpec(s, items, cats, TODAY).blocks;
    expect(a!.table.rows).toHaveLength(1);
    expect(a!.truncated).toBe(true);
    expect(b!.total).toBe(0);
  });
  test("only the items passed in are reported (the caller's visible rows)", () => {
    const s = ok(spec([block({ display: "kpi" })]));
    expect(runViewSpec(s, items.slice(0, 1), cats, TODAY).blocks[0]!.total).toBe(1);
  });
});

// Review 2026-11-27 M1: stored history is untrusted JSON; one bad entry must not break a view.
describe("history dates", () => {
  const messy: RadarItem[] = [
    item({
      name: "Postgres",
      history: [
        { date: null, ring: "assess", note: "No date (public mirror shape)" },
        { ring: "trial" },
        null,
        "2026-01-01",
        { date: "not a date", ring: "trial", note: "" },
        { date: "2024-02", ring: "trial", note: "Month only" },
        { date: "2026-02-30", ring: "trial", note: "Impossible day" },
        { date: "2025-07-15T10:00:00Z", ring: "adopt", note: "Timestamp" },
      ] as unknown as RadarItem["history"],
    }),
    item({ name: "Redis", history: null as unknown as RadarItem["history"] }),
    item({ name: "Kafka", history: { date: "2026-01-01" } as unknown as RadarItem["history"] }),
  ];
  const historyTable = (list: RadarItem[]) =>
    runViewSpec(
      ok(spec([block({ source: "history", columns: ["date", "technology", "ring", "note"] })])),
      list,
      cats,
      TODAY,
    ).blocks[0]!;

  test("entries with a null, missing or unparseable date are skipped, not thrown on", () => {
    const b = historyTable(messy);
    expect(b.total).toBe(2);
    expect(b.table.rows.map((r) => r[0]).sort()).toEqual(["2024-02-01", "2025-07-15"]);
  });
  test("month-only YYYY-MM dates count as the first of the month", () => {
    const b = runViewSpec(
      ok(
        spec([
          block({
            source: "history",
            display: "bar",
            groupBy: ["date"],
            dateBucket: "quarter",
          }),
        ]),
      ),
      messy,
      cats,
      TODAY,
    ).blocks[0]!;
    expect(b.table.rows.map((r) => r[0])).toContain("2024-Q1");
  });
  test("last ring change uses only readable dates", () => {
    const b = runViewSpec(ok(spec([block({ columns: ["name", "lastMoved"] })])), messy, cats, TODAY)
      .blocks[0]!;
    const byName = Object.fromEntries(b.table.rows.map((r) => [r[0], r[1]]));
    expect(byName["Postgres"]).toBe("2025-07-15");
    expect(byName["Redis"]).toBe("");
    expect(byName["Kafka"]).toBe("");
  });
  test("date filters read month-only dates", () => {
    const s = ok(
      spec([
        block({
          source: "history",
          display: "kpi",
          filters: [{ field: "date", op: "before", value: "2024-03-01" }],
        }),
      ]),
    );
    expect(runViewSpec(s, messy, cats, TODAY).blocks[0]!.total).toBe(1);
  });
});

describe("helpers", () => {
  test("export tables have safe, unique sheet names", () => {
    const s = ok(
      spec([
        block({ title: "Hold: in use / by team?" }),
        block({ title: "Hold: in use / by team?" }),
      ]),
    );
    const t = viewReportTables(runViewSpec(s, items, cats, TODAY));
    expect(t[0]!.name).not.toMatch(/[:\\/?*[\]]/);
    expect(t[0]!.name.length).toBeLessThanOrEqual(31);
    expect(t[1]!.name).not.toBe(t[0]!.name);
  });
  test("instructions list the allow-list and never include radar rows", () => {
    const text = viewInstructions("dashboard", cats);
    expect(text).toContain("nextReviewDate (date)");
    expect(text).toContain("Tools, Platforms");
    expect(text).toContain("Never write SQL or code");
    expect(text).not.toContain("Kubernetes");
  });
  test("block rules read as plain English", () => {
    const s = ok(
      spec([
        block({ groupBy: ["quadrant"], filters: [{ field: "ring", op: "eq", value: "hold" }] }),
      ]),
    );
    expect(describeBlock(s.blocks[0]!)).toBe("Technologies where Ring is hold counted by Quadrant");
  });
  test("Archy guesses the builder from the wording", () => {
    expect(guessViewKind("Build me a dashboard of rings")).toBe("dashboard");
    expect(guessViewKind("A chart of ring changes")).toBe("dashboard");
    expect(guessViewKind("List hold technologies with alternatives")).toBe("report");
  });
});
