import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw new Error("R22 browser acceptance requires the disposable database runner");

test("R22 teams, suggestions, Used by chips and Hold report through the real screens", async () => {
  const p = Bun.spawn(["python3", "scripts/r22-browser.py"], { stdout: "pipe", stderr: "pipe" });
  const code = await p.exited;
  const output = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
  console.log(output);
  expect(output).toContain("R22 UI flow passed");
  expect(code).toBe(0);
}, 120000);
