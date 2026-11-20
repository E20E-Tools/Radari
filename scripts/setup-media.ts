/**
 * One-time copy of the large media files (Archy 3D model and picture, intro video, help booklet)
 * into public/media, from where the original site hosted them. Read-only towards that site;
 * skips files that are already present with the right size.
 *   bun run setup:media
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOSTED_MEDIA } from "../src/lib/media";

const source = process.env["MEDIA_SOURCE_ORIGIN"] ?? "https://radar.e20e.tools";
const dir = join(import.meta.dir, "..", "public", "media");
mkdirSync(dir, { recursive: true });

let failed = 0;
for (const m of HOSTED_MEDIA) {
  const target = join(dir, m.file);
  if (existsSync(target) && statSync(target).size === m.size) {
    console.log(`✓ ${m.file} (already present)`);
    continue;
  }
  try {
    const res = await fetch(new URL(m.url, source), { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length !== m.size) throw new Error(`expected ${m.size} bytes, got ${bytes.length}`);
    writeFileSync(target, bytes);
    console.log(`✓ ${m.file} (${(m.size / 1_048_576).toFixed(1)} MB)`);
  } catch (error) {
    failed++;
    console.error(`✗ ${m.file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (failed) {
  console.error(`\n${failed} file(s) could not be copied. Check the connection and run again.`);
  process.exit(1);
}
