import { expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

if (!isDisposableDatabase(process.env))
  throw new Error("R21 browser acceptance requires the disposable database runner");

test("R21 post, edit, reply, hide, unhide and notifications through the real discussion section", async () => {
  const p = Bun.spawn(["python3", "scripts/r21-browser.py"], { stdout: "pipe", stderr: "pipe" });
  const code = await p.exited;
  const output = (await new Response(p.stdout).text()) + (await new Response(p.stderr).text());
  console.log(output);
  expect(output).toContain("R21 UI flow passed");
  expect(code).toBe(0);
}, 120000);
