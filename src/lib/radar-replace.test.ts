import { describe, expect, test, mock } from "bun:test";
import {
  confirmDestructive,
  confirmsOperation,
  previewReplace,
  validateReplace,
} from "./radar-replace";
import type { Category, RadarItem } from "./radar-types";

const cats: Category[] = [
  { id: "tools", name: "Tools", nameAr: "أدوات" },
  { id: "data", name: "Data", nameAr: "بيانات" },
];
const item = (id: string, ring = "adopt", quadrant = "tools") =>
  ({
    id,
    name: id,
    nameAr: id,
    ring,
    quadrant,
    status: "no-change",
    tags: [],
  }) as unknown as RadarItem;

describe("dry-run preview", () => {
  test("counts adds, updates, deletes and quadrant changes", () => {
    const p = previewReplace(
      [item("a"), item("b"), item("c")],
      [item("a"), item("b", "hold"), item("d")],
      cats,
      [cats[0]!],
    );
    expect(p.adds).toEqual(["d"]);
    expect(p.updates).toEqual(["b"]);
    expect(p.deletes).toEqual(["c"]);
    expect(p.unchanged).toBe(1);
    expect(p.categoriesRemoved).toEqual(["data"]);
    expect(p.errors).toEqual([]);
  });
});

describe("validation before any change", () => {
  test("duplicate ids are refused", () => {
    expect(validateReplace([item("a"), item("a")], cats)).toContain("Duplicate technology id: a");
  });
  test("unknown ring or quadrant is refused", () => {
    expect(validateReplace([item("a", "later")], cats).length).toBe(1);
    expect(validateReplace([item("a", "adopt", "nope")], cats).length).toBe(1);
  });
  test("empty quadrants refused", () => {
    expect(validateReplace([], [])).toContain("No quadrants");
  });
});

describe("double confirmation", () => {
  test("requires the exact operation name", () => {
    expect(confirmsOperation("restore_backup", "restore_backup")).toBe(true);
    expect(confirmsOperation("yes", "restore_backup")).toBe(false);
    expect(confirmsOperation(null, "restore_backup")).toBe(false);
  });
  const preview = previewReplace([item("a")], [item("b")], cats, cats);
  function withDialogs(
    accepted: boolean,
    typed: string | null,
    run: (prompt: ReturnType<typeof mock>) => void,
  ) {
    const prompt = mock(() => typed);
    run(Object.assign(prompt, { accepted }));
  }
  test("canceling the preview never proceeds to typed confirmation", () => {
    withDialogs(false, "restore_backup", (prompt) => {
      expect(confirmDestructive("restore_backup", preview, false, prompt)).toBe(false);
      expect(prompt).not.toHaveBeenCalled();
    });
  });
  test("accepting the preview alone cannot authorize replacement", () => {
    withDialogs(true, "yes", (prompt) =>
      expect(confirmDestructive("restore_backup", preview, true, prompt)).toBe(false),
    );
  });
  test("canceling typed confirmation cannot authorize replacement", () => {
    withDialogs(true, null, (prompt) =>
      expect(confirmDestructive("restore_backup", preview, true, prompt)).toBe(false),
    );
  });
  test("both confirmation steps allow only the matching operation", () => {
    withDialogs(true, "restore_backup", (prompt) => {
      expect(confirmDestructive("restore_backup", preview, true, prompt)).toBe(true);
      expect(confirmDestructive("import_replace", preview, true, prompt)).toBe(false);
    });
  });
});
