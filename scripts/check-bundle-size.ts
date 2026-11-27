/**
 * Bundle-size budget (run after `bun run build`). Fails when the browser bundle grows past the
 * limits below — about 10–15% above the sizes measured on 21 Nov 2026. Raise a limit only on purpose,
 * in the same change that explains why. Sizes are gzip-compressed (what users download).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const DIR = process.argv[2] ?? ".output/public/assets";
const KB = 1024;
const BUDGET = {
  // All JS chunks together (most load only on the page that needs them). Raised from 1450 KB on
  // 27 Nov 2026 for the AI report/dashboard builder (~11 KB, all in lazy chunks: builder, panels,
  // spec/hand-off, chart view); main was already within a few KB of the old limit.
  totalJs: 1480 * KB,
  largestChunk: 175 * KB, // any single JS chunk
  totalCss: 50 * KB,
};

const files = readdirSync(DIR);
const gz = (f: string) => gzipSync(readFileSync(join(DIR, f)), { level: 9 }).length;
const js = files.filter((f) => f.endsWith(".js")).map((f) => ({ f, n: gz(f) }));
const css = files.filter((f) => f.endsWith(".css")).reduce((n, f) => n + gz(f), 0);
const totalJs = js.reduce((n, x) => n + x.n, 0);
const largest = js.reduce((a, b) => (b.n > a.n ? b : a), { f: "-", n: 0 });

const kb = (n: number) => `${(n / KB).toFixed(0)} KB`;
const checks: [string, number, number][] = [
  ["All JavaScript", totalJs, BUDGET.totalJs],
  [`Largest chunk (${largest.f})`, largest.n, BUDGET.largestChunk],
  ["All CSS", css, BUDGET.totalCss],
];
let failed = false;
for (const [name, size, limit] of checks) {
  const ok = size <= limit;
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${kb(size)} (limit ${kb(limit)})`);
}
if (failed) {
  console.error(
    "Bundle size over budget. Split the new code into a lazy chunk, or raise the limit on purpose.",
  );
  process.exit(1);
}
