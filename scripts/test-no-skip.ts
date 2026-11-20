// Runs `bun test <args>` and fails if any test was skipped, so permission tests can't silently pass by not running.
import { isDisposableDatabase } from "./disposable-db";

if (!isDisposableDatabase(process.env)) {
  console.error(
    "Refusing permission tests without a matching disposable database marker; run bun run test:db.",
  );
  process.exit(1);
}
const p = Bun.spawn(["bun", "--no-env-file", "test", ...Bun.argv.slice(2)], {
  stdout: "pipe",
  stderr: "pipe",
});
const [out, err, code] = await Promise.all([
  new Response(p.stdout).text(),
  new Response(p.stderr).text(),
  p.exited,
]);
process.stdout.write(out);
process.stderr.write(err);
const skipped = Number(/(\d+) skip\b/.exec(out + err)?.[1] ?? 0);
const passed = Number(/(\d+) pass\b/.exec(out + err)?.[1] ?? 0);
if (code !== 0) process.exit(code);
if (skipped > 0 || passed === 0) {
  console.error(
    `\n✗ ${skipped} test(s) skipped, ${passed} passed — the test database was not reachable.`,
  );
  process.exit(1);
}
console.log(`\n✓ ${passed} permission tests ran against the throwaway database, none skipped.`);
