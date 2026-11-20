// Public projection allowlist. Skipped without a privileged connection.
import { describe, expect, test } from "bun:test";

async function run(sql: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, code] = await Promise.all([new Response(p.stdout).text(), p.exited]);
  return { ok: code === 0, out: out.trim() };
}
// Functions are not executable by PUBLIC, so only a privileged connection can run this check.
const hasDb =
  Boolean(process.env.PGHOST) &&
  (await run("select has_function_privilege('public.sanitize_radar_item(jsonb)', 'execute')"))
    .out === "t";
const probe = `'{"id":"x","name":"n","ring":"adopt","adrUrl":"https://int/adr","techChampion":"a","teamsUsing":"t","securityStatus":"s","nextReviewDate":"d","futureField":1,"documentationUrl":"javascript:alert(1)","history":[{"date":"2026","ring":"adopt","note":"internal"}]}'`;

describe.skipIf(!hasDb)("public allowlist", () => {
  test("internal, ADR and unknown fields are dropped", async () => {
    const r = await run(`select public.sanitize_radar_item(${probe}::jsonb)::text`);
    for (const k of [
      "adrUrl",
      "techChampion",
      "teamsUsing",
      "securityStatus",
      "nextReviewDate",
      "futureField",
      "note",
      "javascript",
    ])
      expect(r.out).not.toContain(k);
    expect(r.out).toContain('"name": "n"');
  });
});
