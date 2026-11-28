import { expect, test } from "bun:test";
import {
  LAYOUT_BUNDLE_KIND,
  defaultsFor,
  exportLayouts,
  importLayouts,
  type LayoutChoices,
} from "./page-layout-bundle";
import { DEFAULT_GOVCOM_PARTS } from "./govcom-parts";
import { DEFAULT_REQUESTS_LAYOUT } from "./requests-layout";
import { DEFAULT_REPORTS_VIEWS } from "./reports-views";

const chosen: LayoutChoices = {
  techPageLayout: "dossier",
  govcomLayout: "mission",
  requestsLayout: { ...DEFAULT_REQUESTS_LAYOUT, queue: "board", decisionLog: true },
  govcomParts: { ...DEFAULT_GOVCOM_PARTS, team: "cards", minutes: "formatted" },
  reportsViews: { ...DEFAULT_REPORTS_VIEWS, daily: "heatmap" },
};

test("export then import gives back the same choices", () => {
  const r = importLayouts(exportLayouts(chosen));
  expect(r).toEqual({ ok: true, choices: chosen });
});

test("bad files are refused with a reason", () => {
  expect(importLayouts("not json")).toEqual({ ok: false, error: "The file is not valid JSON." });
  expect(importLayouts('{"kind":"other","version":1}').ok).toBe(false);
  expect(importLayouts(`{"kind":"${LAYOUT_BUNDLE_KIND}","version":2}`)).toMatchObject({
    ok: false,
    error: "This page layouts file is from a different version.",
  });
  expect(importLayouts(`{"kind":"${LAYOUT_BUNDLE_KIND}","version":1}`)).toMatchObject({
    ok: false,
    error: "The file has no page layout choices.",
  });
  expect(importLayouts("x".repeat(20_001)).ok).toBe(false);
});

test("import keeps only areas present and validates values inside them", () => {
  const r = importLayouts(
    JSON.stringify({
      kind: LAYOUT_BUNDLE_KIND,
      version: 1,
      techPageLayout: "<script>",
      requestsLayout: { queue: "inbox", filters: "nonsense" },
    }),
  );
  expect(r).toEqual({
    ok: true,
    choices: {
      techPageLayout: "classic",
      requestsLayout: { ...DEFAULT_REQUESTS_LAYOUT, queue: "inbox" },
    },
  });
});

test("reset gives each area its defaults", () => {
  expect(defaultsFor("pages")).toEqual({ techPageLayout: "classic", govcomLayout: "classic" });
  expect(defaultsFor("requests")).toEqual({ requestsLayout: DEFAULT_REQUESTS_LAYOUT });
  expect(defaultsFor("govcom")).toEqual({ govcomParts: DEFAULT_GOVCOM_PARTS });
  expect(defaultsFor("reports")).toEqual({ reportsViews: DEFAULT_REPORTS_VIEWS });
});
