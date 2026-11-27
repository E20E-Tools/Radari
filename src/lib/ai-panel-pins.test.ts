import { describe, expect, test } from "bun:test";
import {
  canPin,
  effectivePinned,
  isMissingTable,
  pinTarget,
  readPinRows,
  type PanelPinRow,
} from "./ai-panel-pins";

// Review 2026-11-27 L5: a shared panel's pin is per person; private panels keep the panel row.
const ME = "me";
const ADMIN = "admin";
const shared: PanelPinRow = { id: "p1", owner_id: ADMIN, pinned: true, shared: true };
const mineShared: PanelPinRow = { id: "p2", owner_id: ME, pinned: true, shared: true };
const minePrivate: PanelPinRow = { id: "p3", owner_id: ME, pinned: false, shared: false };
const installed = (pins: [string, boolean][] = []) => ({ installed: true, pins: new Map(pins) });
const pending = { installed: false, pins: new Map<string, boolean>() };

describe("reading the pin table", () => {
  test("rows become a map; junk rows are ignored", () => {
    const t = readPinRows(
      [{ panel_id: "p1", pinned: false }, { panel_id: 5, pinned: true }, null, { panel_id: "p2" }],
      null,
    );
    expect(t.installed).toBe(true);
    expect([...t.pins]).toEqual([["p1", false]]);
  });
  test("a missing table means not installed yet, never an error", () => {
    for (const code of ["42P01", "PGRST205"]) {
      expect(isMissingTable({ code })).toBe(true);
      expect(readPinRows(null, { code }).installed).toBe(false);
    }
  });
  test("any other read error keeps the table counted as installed (no silent fallback)", () => {
    expect(readPinRows(null, { code: "57014" }).installed).toBe(true);
    expect(isMissingTable(null)).toBe(false);
  });
});

describe("effective pin", () => {
  test("a shared panel uses the person's own choice, else the panel's default", () => {
    expect(effectivePinned(shared, installed([["p1", false]]))).toBe(false);
    expect(effectivePinned(shared, installed())).toBe(true);
  });
  test("the admin's own choice for a shared panel does not change anyone else's", () => {
    const adminView = installed([["p1", false]]);
    const viewerView = installed();
    expect(effectivePinned(shared, adminView)).toBe(false);
    expect(effectivePinned(shared, viewerView)).toBe(true);
  });
  test("private panels and the not-yet-installed table use the panel row", () => {
    expect(effectivePinned(minePrivate, installed([["p3", true]]))).toBe(false);
    expect(effectivePinned(shared, pending)).toBe(true);
  });
});

describe("who may pin, and where it is written", () => {
  test("with personal pins, anyone who sees a shared panel pins it for themself", () => {
    expect(canPin(shared, ME, installed())).toBe(true);
    expect(pinTarget(shared, ME, true)).toBe("personal");
    expect(pinTarget(mineShared, ME, true)).toBe("personal"); // the owner too
  });
  test("private panels: only the owner, on the panel row", () => {
    expect(canPin(minePrivate, ME, installed())).toBe(true);
    expect(pinTarget(minePrivate, ME, true)).toBe("panel");
    expect(canPin(minePrivate, ADMIN, installed())).toBe(false);
    expect(pinTarget(minePrivate, ADMIN, true)).toBe("denied");
  });
  test("before the table exists: today's behaviour (owner changes the row, others cannot)", () => {
    expect(canPin(shared, ME, pending)).toBe(false);
    expect(pinTarget(shared, ME, false)).toBe("denied");
    expect(canPin(mineShared, ME, pending)).toBe(true);
    expect(pinTarget(mineShared, ME, false)).toBe("panel");
  });
});
