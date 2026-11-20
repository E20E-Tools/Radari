import { test, expect } from "bun:test";
import {
  RING_LABELS,
  STATUS_LABELS,
  buildTemplateRows,
  mapHeaders,
  rowsToItems,
} from "./radar-import";
import { DEFAULT_CATEGORIES } from "./radar-store";

const opts = {
  categories: DEFAULT_CATEGORIES.map((c) => ({
    ...c,
    nameAr: c.id === "platforms" ? "المنصات والبنية التحتية" : c.nameAr,
  })),
  ringLabels: RING_LABELS,
  statusLabels: STATUS_LABELS,
  existing: [],
};

test("maps a full row and ignores Arabic columns from old sheets", () => {
  const res = rowsToItems(
    [
      {
        name: "Kubernetes",
        nameAr: "كوبيرنيتيز",
        quadrant: "Platforms & Infrastructure",
        ring: "Adopt",
        status: "",
        tags: "orchestration, containers",
        description: "Container orchestration",
        descriptionAr: "تنسيق الحاويات",
        rationale: "Stable",
        rationaleAr: "مستقر",
        id: "kubernetes",
      },
    ],
    opts,
  );
  expect(res.items).toHaveLength(1);
  expect(res.items[0]).toMatchObject({
    id: "kubernetes",
    name: "Kubernetes",
    nameAr: "", // Arabic retired: Arabic cells in old sheets are ignored
    quadrant: "platforms",
    ring: "adopt",
    status: "no-change",
    tags: ["orchestration", "containers"],
    rationale: "Stable",
    rationaleAr: "",
  });
  expect(res.problems).toEqual([]);
});

test("rejects rows with over-limit or unsafe fields instead of truncating them", () => {
  const res = rowsToItems(
    [
      // The first row defines which columns exist, so it lists them all with valid values.
      {
        name: "Good",
        quadrant: "tools",
        ring: "trial",
        documentationUrl: "https://example.com",
        adrUrl: "https://example.com/adr",
        nextReviewDate: "2027-03-31",
        tags: "ok",
      },
      { name: "n".repeat(121), quadrant: "tools", ring: "trial" },
      {
        name: "BadLink",
        quadrant: "tools",
        ring: "trial",
        documentationUrl: "javascript:alert(1)",
      },
      { name: "BadLink2", quadrant: "tools", ring: "trial", adrUrl: "http://example.com" },
      { name: "BadDate", quadrant: "tools", ring: "trial", nextReviewDate: "March 2027" },
      { name: "LongTag", quadrant: "tools", ring: "trial", tags: "t".repeat(61) },
    ],
    opts,
  );
  expect(res.items.map((i) => i.id)).toEqual(["good"]);
  const all = res.problems.join("\n");
  expect(all).toContain("Row 3");
  expect(all).toContain("name is 121 chars");
  expect(all).toContain("documentationUrl");
  expect(all).toContain("adrUrl");
  expect(all).toContain("YYYY-MM-DD");
  expect(all).toContain("tag");
  // Every bad row is named and skipped.
  expect(res.problems.every((p) => p.endsWith("— skipped"))).toBe(true);
});

test("a rejected row frees its id for a later row", () => {
  const res = rowsToItems(
    [
      { name: "n".repeat(121), quadrant: "tools", ring: "trial", id: "dup" },
      { name: "Fine", quadrant: "tools", ring: "trial", id: "dup" },
    ],
    opts,
  );
  expect(res.items.map((i) => i.id)).toEqual(["dup"]);
});

test("skips a row whose category is not on the radar and reports the row number", () => {
  const res = rowsToItems(
    [
      { name: "Good", quadrant: "tools", ring: "trial" },
      { name: "Bad", quadrant: "Crypto", ring: "trial" },
    ],
    opts,
  );
  expect(res.items.map((i) => i.name)).toEqual(["Good"]);
  expect(res.problems).toEqual(['Row 3: unknown category "Crypto" — skipped']);
});

test("skips a row without a ring, since the ring decides where it is plotted", () => {
  const res = rowsToItems([{ name: "NoRing", quadrant: "data", ring: "" }], opts);
  expect(res.items).toHaveLength(0);
  expect(res.problems.join("\n")).toContain("Row 2: unknown ring");
});

test("keeps ids unique instead of overwriting an existing technology", () => {
  const res = rowsToItems(
    [
      { name: "DuckDB", quadrant: "data", ring: "assess", id: "duckdb" },
      { name: "DuckDB again", quadrant: "data", ring: "assess", id: "duckdb" },
    ],
    opts,
  );
  expect(res.items.map((i) => i.id)).toEqual(["duckdb", "duckdb-2"]);
  expect(res.problems.some((p) => p.includes('id "duckdb" already used'))).toBe(true);
});

test("unknown change values fall back to no-change with a note", () => {
  const res = rowsToItems([{ name: "X", quadrant: "tools", ring: "hold", status: "maybe" }], opts);
  expect(res.items[0]?.status).toBe("no-change");
  expect(res.problems.join("\n")).toContain("treated as no change");
});

test("template headers map back to columns and the template lists current categories", () => {
  const mapped = mapHeaders(["name", "Name (Arabic)", "Category", "Ring", "Tags"]);
  expect(mapped).toMatchObject({
    name: "name",
    quadrant: "Category",
    ring: "Ring",
    tags: "Tags",
  });
  expect(mapped).not.toHaveProperty("nameAr");
  const { examples, categories, guide } = buildTemplateRows(DEFAULT_CATEGORIES);
  expect(examples).toHaveLength(2);
  expect(categories).toEqual(DEFAULT_CATEGORIES);
  expect(guide.length).toBeGreaterThan(3);
  expect(Object.keys(examples[0] ?? {}).filter((k) => k !== "id")).toEqual(
    expect.arrayContaining([
      "name",
      "quadrant",
      "ring",
      "status",
      "tags",
      "description",
      "rationale",
    ]),
  );
  expect(Object.keys(examples[0] ?? {}).some((k) => k.endsWith("Ar"))).toBe(false);
});

import { snapshotAt } from "@/lib/snapshot";
test("historical snapshot uses ring from latest history entry on or before date", () => {
  const base = {
    id: "x",
    name: "X",
    nameAr: "X",
    quadrant: "tools",
    ring: "adopt",
    status: "no-change",
    tags: [],
    description: "",
    descriptionAr: "",
    rationale: "",
    rationaleAr: "",
  } as const;
  const item = {
    ...base,
    tags: [],
    history: [
      { date: "2024-01-01", ring: "assess", note: "", noteAr: "" },
      { date: "2025-01-01", ring: "adopt", note: "", noteAr: "" },
    ],
  } as never;
  expect(snapshotAt([item], "2024-06-01")[0]!.ring).toBe("assess");
  expect(snapshotAt([item], "2023-01-01")).toHaveLength(0);
});

test("template includes the newer fields, allowed values and current technologies", () => {
  const item = {
    id: "k8s",
    name: "K8s",
    nameAr: "ك",
    quadrant: DEFAULT_CATEGORIES[0]!.id,
    ring: "adopt",
    status: "new",
    tags: ["ops"],
    description: "",
    descriptionAr: "",
    rationale: "",
    rationaleAr: "",
    history: [],
    license: "MIT",
    teamsUsing: "Platform",
  } as never;
  const { examples, values, currentRows } = buildTemplateRows(DEFAULT_CATEGORIES, [item]);
  expect(Object.keys(examples[0]!)).toEqual(
    expect.arrayContaining(["license", "nextReviewDate", "adrUrl"]),
  );
  expect(values.map((v) => v.license)).toContain("MIT");
  expect(values.map((v) => v.ring)).toEqual(expect.arrayContaining(["adopt", "hold"]));
  expect(currentRows[0]).toMatchObject({ id: "k8s", license: "MIT", tags: "ops" });
});

test("a blank optional cell keeps the existing value; a filled one replaces it", () => {
  const prev = {
    id: "k8s",
    name: "K8s",
    nameAr: "ك",
    quadrant: DEFAULT_CATEGORIES[0]!.id,
    ring: "adopt",
    status: "new",
    tags: [],
    description: "",
    descriptionAr: "",
    rationale: "",
    rationaleAr: "",
    history: [],
    license: "MIT",
    techChampion: "Ali",
  } as never;
  const res = rowsToItems(
    [
      {
        id: "k8s",
        name: "K8s",
        quadrant: DEFAULT_CATEGORIES[0]!.name,
        ring: "adopt",
        license: "",
        techChampion: "Sara",
      },
    ],
    {
      matchExisting: true,
      categories: DEFAULT_CATEGORIES,
      ringLabels: RING_LABELS,
      statusLabels: STATUS_LABELS,
      existing: [prev],
    },
  );
  expect(res.items[0]).toMatchObject({ license: "MIT", techChampion: "Sara" });
});

import { agreesWithRequest } from "./request-advice";
test("AI advice agrees only when both quadrant and ring match the request", () => {
  expect(
    agreesWithRequest({ quadrant: "tools", ring: "trial" }, { quadrant: "tools", ring: "trial" }),
  ).toBe(true);
  expect(
    agreesWithRequest({ quadrant: "tools", ring: "hold" }, { quadrant: "tools", ring: "trial" }),
  ).toBe(false);
});

test("old sheets with Arabic columns and headers still import; updates keep stored Arabic values", () => {
  const existing = [
    {
      id: "kafka",
      name: "Kafka",
      nameAr: "كافكا",
      descriptionAr: "وصف",
      rationaleAr: "سبب",
      quadrant: "platforms",
      ring: "trial",
      status: "no-change",
      tags: [],
      description: "",
      rationale: "",
      history: [],
    },
  ] as never;
  const res = rowsToItems(
    [
      {
        name: "Kafka",
        "Name (Arabic)": "اسم جديد",
        "الاسم (عربي)": "اسم آخر",
        descriptionAr: "وصف جديد",
        quadrant: "Platforms & Infrastructure",
        ring: "Adopt",
        id: "kafka",
      },
    ],
    { ...opts, matchExisting: true, existing },
  );
  expect(res.problems).toEqual([]);
  expect(res.items[0]).toMatchObject({
    name: "Kafka",
    ring: "adopt",
    nameAr: "كافكا",
    descriptionAr: "وصف",
    rationaleAr: "سبب",
  });
});
