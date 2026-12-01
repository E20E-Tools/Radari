import { describe, expect, test } from "bun:test";
import { headerLabels, labelStackTable, restoreTableRoles, visibleText } from "./table-stack";

type Fake = {
  nodeType: number;
  textContent?: string;
  childNodes: Fake[];
  classList: { contains: (c: string) => boolean };
  colSpan: number;
  attrs: Map<string, string>;
  hasAttribute: (n: string) => boolean;
  getAttribute: (n: string) => string | null;
  setAttribute: (n: string, v: string) => void;
  removeAttribute: (n: string) => void;
};

const text = (t: string) => ({ nodeType: 3, textContent: t, childNodes: [] }) as unknown as Fake;
function el(children: (Fake | string)[] = [], opts: { cls?: string; span?: number } = {}): Fake {
  const attrs = new Map<string, string>();
  return {
    nodeType: 1,
    childNodes: children.map((c) => (typeof c === "string" ? text(c) : c)),
    classList: { contains: (c) => (opts.cls ?? "").split(" ").includes(c) },
    colSpan: opts.span ?? 1,
    attrs,
    hasAttribute: (n) => attrs.has(n),
    getAttribute: (n) => attrs.get(n) ?? null,
    setAttribute: (n, v) => void attrs.set(n, v),
    removeAttribute: (n) => void attrs.delete(n),
  };
}
const table = (head: Fake[], body: Fake[][]) =>
  ({
    tHead: { rows: [{ cells: head }] },
    tBodies: [{ rows: body.map((cells) => ({ cells })) }],
  }) as unknown as HTMLTableElement;

describe("table-stack labels", () => {
  test("visible header text skips screen-reader-only text", () => {
    const th = el(["Name ", el(["sorted ascending"], { cls: "sr-only" })]);
    expect(visibleText(th as unknown as Element)).toBe("Name");
  });

  test("spanning headers repeat their label", () => {
    const t = table([el(["A"]), el(["B"], { span: 2 })], []);
    expect(headerLabels(t)).toEqual(["A", "B", "B"]);
  });

  test("title column, screen-reader-only columns and spanning cells get no label", () => {
    const head = [el([el(["Select"], { cls: "sr-only" })]), el(["Technology"]), el(["Ring"])];
    const row = [el(), el(["Rust"]), el(["Adopt"])];
    const empty = [el(["Nothing"], { span: 3 })];
    labelStackTable(table(head, [row, empty]));
    expect(row.map((c) => c.getAttribute("data-label"))).toEqual([null, null, "Ring"]);
    expect(empty[0]!.hasAttribute("data-label")).toBe(false);
  });

  test("labels written in the markup are kept; filled-in labels follow the header", () => {
    const own = el();
    own.setAttribute("data-label", "Mine");
    const head = [el(["Name"]), el(["Ring"]), el(["Owner"])];
    const row = [el(), own, el()];
    labelStackTable(table(head, [row]));
    expect(own.getAttribute("data-label")).toBe("Mine");
    expect(row[2]!.getAttribute("data-label")).toBe("Owner");
    const renamed = [el(["Name"]), el(["Ring"]), el(["Steward"])];
    labelStackTable(table(renamed, [row]));
    expect(row[2]!.getAttribute("data-label")).toBe("Steward");
  });

  test("restores table roles that the card layout hides from some screen readers", () => {
    const node = (tagName: string, extra: object = {}) => {
      const attrs = new Map<string, string>();
      return {
        tagName,
        getAttribute: (n: string) => attrs.get(n) ?? null,
        setAttribute: (n: string, v: string) => void attrs.set(n, v),
        ...extra,
      };
    };
    const th = node("TH");
    const rowTh = node("TH");
    const td = node("TD");
    const head = node("THEAD", { rows: [node("TR", { cells: [th] })] });
    const body = node("TBODY", { rows: [node("TR", { cells: [rowTh, td] })] });
    const table = node("TABLE", { tHead: head, tBodies: [body], tFoot: null });
    restoreTableRoles(table as unknown as HTMLTableElement);
    expect(table.getAttribute("role")).toBe("table");
    expect(head.getAttribute("role")).toBe("rowgroup");
    expect(body.getAttribute("role")).toBe("rowgroup");
    expect(th.getAttribute("role")).toBe("columnheader");
    expect(rowTh.getAttribute("role")).toBe("rowheader");
    expect(td.getAttribute("role")).toBe("cell");
  });
});
