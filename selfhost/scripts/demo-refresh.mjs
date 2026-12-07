#!/usr/bin/env node
// Tech Radar self-hosted: refreshes the demo data a new installation starts with
// (src/selfhost/server/demo-data.ts) from the public feed of the hosted radar.
//   node selfhost/scripts/demo-refresh.mjs [feed-url]
// Only what guests already see is used (the public feed: no accounts, owners, reviews or settings).
// The look (theme, fonts, footer, quadrant names) is kept as written in demo-data.ts.
import { readFileSync, writeFileSync } from "node:fs";

const FEED = process.argv[2] || "https://radar.e20e.tools/api/public/radar";
const FILE = new URL("../../src/selfhost/server/demo-data.ts", import.meta.url);
const KEEP = [
  "id",
  "name",
  "quadrant",
  "ring",
  "status",
  "tags",
  "description",
  "rationale",
  "license",
];

const r = await fetch(FEED, { headers: { accept: "application/json" } });
if (!r.ok) throw new Error(`${FEED}: HTTP ${r.status}`);
const feed = await r.json();
if (!Array.isArray(feed.items) || feed.items.length === 0) throw new Error("the feed has no items");
const items = feed.items.map((it) => {
  const out = {};
  for (const k of KEEP) if (it[k] !== undefined && it[k] !== null && it[k] !== "") out[k] = it[k];
  if (!Array.isArray(out.tags)) out.tags = [];
  return out;
});
const src = readFileSync(FILE, "utf8");
const start = src.indexOf("export const DEMO_ITEMS");
const end = src.indexOf("// end of DEMO_ITEMS");
if (start < 0 || end < 0) throw new Error("demo-data.ts markers not found");
const block = `export const DEMO_ITEMS: DemoItem[] = ${JSON.stringify(items, null, 2)};\n`;
writeFileSync(FILE, src.slice(0, start) + block + src.slice(end));
console.log(`demo-data.ts: ${items.length} technologies from ${FEED}`);
