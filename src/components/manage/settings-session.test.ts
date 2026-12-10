import { expect, test } from "bun:test";
import {
  FAVORITE_SETTINGS_LIMIT,
  favoriteSections,
  favoriteLimitReached,
  favoriteSettingsKey,
  hiddenFavoriteCount,
  recentSections,
  rememberSection,
  saveForms,
  toggleFavoriteSection,
} from "./settings-session";

test("recent sections retain only four distinct, accessible sections", () => {
  expect(rememberSection(["a", "b", "c", "d"], "e")).toEqual(["e", "a", "b", "c"]);
  expect(rememberSection(["a", "b"], "b")).toEqual(["b", "a"]);
  expect(recentSections('["admin","a","a","b"]', ["a", "b"])).toEqual(["a", "b"]);
  expect(recentSections("bad", ["a"])).toEqual([]);
});
test("favorite sections are account-keyed, bounded and restricted to registry ids", () => {
  expect(favoriteSettingsKey("account-a")).not.toBe(favoriteSettingsKey("account-b"));
  const valid = Array.from({ length: 12 }, (_, i) => `section-${i}`);
  const raw = JSON.stringify([...valid, "not-registered", "section-1", 4, null]);
  const parsed = favoriteSections(raw, valid);
  // Bounded by the registry (de-duplicated known ids only), so hidden pins are never evicted on read.
  expect(parsed).toEqual(valid);
  expect(parsed.length).toBeLessThanOrEqual(valid.length);
  expect(new Set(parsed).size).toBe(parsed.length);
  expect(parsed.every((id) => valid.includes(id))).toBe(true);
  expect(favoriteSections("not json", valid)).toEqual([]);
  expect(favoriteSections("x".repeat(4097), valid)).toEqual([]);
});

test("pin toggles reject unknown ids and never duplicate or exceed the bound", () => {
  const valid = ["a", "b", "c"];
  expect(toggleFavoriteSection(["a"], "a", valid)).toEqual([]);
  expect(toggleFavoriteSection(["a"], "b", valid)).toEqual(["b", "a"]);
  expect(toggleFavoriteSection(["a"], "unknown", valid)).toEqual(["a"]);
  const many = Array.from({ length: 12 }, (_, i) => `s${i}`);
  expect(toggleFavoriteSection(many.slice(0, 8), "s8", many)).toHaveLength(8);
});

test("saved pins and recents resolve the merged sections without duplicating them", () => {
  const saved = '["permissions","users","committee","requests-review","__proto__"]';
  expect(favoriteSections(saved, ["users", "requests-review"])).toEqual([
    "users",
    "requests-review",
  ]);
  expect(recentSections(saved, ["users"])).toEqual(["users"]);
});

test("a ninth pin is refused without evicting any of the eight existing favorites", () => {
  const many = Array.from({ length: 12 }, (_, i) => `s${i}`);
  const eight = many.slice(0, 8);
  expect(FAVORITE_SETTINGS_LIMIT).toBe(8);
  expect(favoriteLimitReached(eight, "s8", many)).toBe(true);
  expect(toggleFavoriteSection(eight, "s8", many)).toEqual(eight);
  // Unpinning and re-pinning an existing favorite is still allowed at the limit.
  expect(favoriteLimitReached(eight, "s3", many)).toBe(false);
  expect(toggleFavoriteSection(eight, "s3", many)).not.toContain("s3");
  // Seven pins leave room for one more; unknown ids never count as reaching the limit.
  expect(favoriteLimitReached(eight.slice(0, 7), "s8", many)).toBe(false);
  expect(toggleFavoriteSection(eight.slice(0, 7), "s8", many)).toEqual([
    "s8",
    ...eight.slice(0, 7),
  ]);
  expect(favoriteLimitReached(eight, "unknown", many)).toBe(false);
});

test("pins hidden by a role or feature change never block new pins and are kept, not evicted", () => {
  const registry = Array.from({ length: 12 }, (_, i) => `s${i}`);
  const hidden = registry.slice(0, 8); // stored earlier, no longer openable
  const visible = registry.slice(8); // what this person can open now
  expect(hiddenFavoriteCount(hidden, visible)).toBe(8);
  expect(favoriteLimitReached(hidden, "s8", registry, visible)).toBe(false);
  const next = toggleFavoriteSection(hidden, "s8", registry, visible);
  expect(next).toEqual(["s8", ...hidden]);
  expect(hiddenFavoriteCount(next, visible)).toBe(8);
  // Eight visible pins still reach the limit even when hidden pins are also stored.
  const eightVisible = Array.from({ length: 8 }, (_, i) => `v${i}`);
  const all = [...registry, ...eightVisible, "v8"];
  const shown = [...eightVisible, "v8"];
  const stored = [...eightVisible, ...hidden];
  expect(favoriteLimitReached(stored, "v8", all, shown)).toBe(true);
  expect(toggleFavoriteSection(stored, "v8", all, shown)).toEqual(stored);
  // Stored hidden pins survive a reload unchanged.
  expect(favoriteSections(JSON.stringify(next), registry)).toEqual(next);
});

test("partial saves report each outcome and continue after refused or thrown saves", async () => {
  const dirty = [true, true, true, true];
  const result = await saveForms([
    {
      label: "Branding",
      save: async () => {
        dirty[0] = false;
        return true;
      },
    },
    { label: "Colours", save: async () => false },
    {
      label: "Navigation",
      save: async () => {
        throw new Error("offline");
      },
    },
    {
      label: "Font",
      save: async () => {
        dirty[3] = false;
        return true;
      },
    },
  ]);
  expect(result).toEqual({ saved: ["Branding", "Font"], failed: ["Colours", "Navigation"] });
  expect(dirty).toEqual([false, true, true, false]);
});
