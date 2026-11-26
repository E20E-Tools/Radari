import { describe, expect, test } from "bun:test";
import {
  embedComplete,
  embedHeight,
  embedItems,
  embedSnippet,
  embedUrl,
  parseEmbedSearch,
} from "./embed-views";
import type { RadarItem } from "./radar-types";

const item = (id: string, quadrant: string, ring: RadarItem["ring"]) =>
  ({
    id,
    name: id.toUpperCase(),
    quadrant,
    ring,
    status: "no-change",
    tags: [],
    description: "",
    rationale: "",
    history: [],
  }) as RadarItem;
const items = [
  item("a", "tools", "adopt"),
  item("b", "tools", "hold"),
  item("c", "langs", "adopt"),
];

describe("embed views", () => {
  test("parsing keeps the old radar parameters and defaults", () => {
    const o = parseEmbedSearch({
      theme: "dark",
      size: "9999",
      rings: "adopt,bogus",
      sections: "tools",
    });
    expect(o).toMatchObject({
      view: "radar",
      theme: "dark",
      size: 1600,
      rings: ["adopt"],
      quadrants: ["tools"],
    });
    expect(parseEmbedSearch({}).size).toBe(600);
    expect(parseEmbedSearch({ view: "evil", ring: "nope" })).toMatchObject({
      view: "radar",
      ring: "",
    });
  });

  test("each view shows only its own technologies", () => {
    expect(
      embedItems(items, parseEmbedSearch({ view: "quadrant", quadrant: "tools" })).map((i) => i.id),
    ).toEqual(["a", "b"]);
    expect(
      embedItems(items, parseEmbedSearch({ view: "ring", ring: "adopt" })).map((i) => i.id),
    ).toEqual(["a", "c"]);
    expect(
      embedItems(items, parseEmbedSearch({ view: "tech", item: "c" })).map((i) => i.id),
    ).toEqual(["c"]);
    expect(embedItems(items, parseEmbedSearch({ view: "tech", item: "zz" }))).toEqual([]);
    expect(embedItems(items, parseEmbedSearch({ rings: "hold" })).map((i) => i.id)).toEqual(["b"]);
  });

  test("a focused view needs its target", () => {
    expect(embedComplete(parseEmbedSearch({ view: "quadrant" }))).toBe(false);
    expect(embedComplete(parseEmbedSearch({ view: "ring", ring: "trial" }))).toBe(true);
    expect(embedComplete(parseEmbedSearch({ view: "tech" }))).toBe(false);
  });

  test("URLs stay on the one framable /embed path and round-trip", () => {
    const url = embedUrl("https://radar.example", { view: "tech", theme: "light", item: "a b&c" });
    expect(url.startsWith("https://radar.example/embed?")).toBe(true);
    const back = parseEmbedSearch(Object.fromEntries(new URL(url).searchParams));
    expect(back).toMatchObject({ view: "tech", item: "a b&c" });
    expect(embedUrl("", { view: "ring", theme: "dark", size: 500, ring: "assess" })).toBe(
      "/embed?view=ring&theme=dark&size=500&ring=assess",
    );
    expect(embedUrl("", { view: "radar", theme: "light", size: 600 })).toBe(
      "/embed?theme=light&size=600",
    );
  });

  test("the snippet escapes attribute values", () => {
    const s = embedSnippet(
      '/embed?view=tech&item=x"><script>',
      { view: "tech", size: 600 },
      'A "quoted" <name>',
    );
    expect(s).not.toContain("<script>");
    expect(s).toContain("&amp;item=x&quot;&gt;&lt;script&gt;");
    expect(s).toContain('title="A &quot;quoted&quot; &lt;name&gt;"');
    expect(embedHeight({ view: "tech", size: 600 })).toBe(260);
    expect(embedHeight({ view: "radar", size: 600 })).toBe(700);
  });
});
