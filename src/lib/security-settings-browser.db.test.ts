import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw new Error("R05 browser acceptance requires the disposable database runner");

test("R05 request, approve, apply and reject through the real settings screen", async () => {
  const p = Bun.spawn(["python3", "scripts/r05-browser.py"], { stdout: "pipe", stderr: "pipe" });
  const code = await p.exited;
  const output = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
  console.log(output);
  expect(output).toContain("R05 UI flow passed");
  expect(code).toBe(0);
}, 120000);
