import { describe, expect, test } from "bun:test";

// Direct-RPC tests: every call below bypasses the frontend on purpose, to prove the
// database itself rejects over-limit fields, bad links and oversized payloads.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
async function sql(q: string) {
  if (!isolated) throw new Error("Disposable database required");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${q}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}

const USER = "ababab01-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const seed = (role: string) => `
  insert into auth.users(id,email,aud,role) values
  ('${USER}','wrv@example.invalid','authenticated','authenticated') on conflict(id) do nothing;
  update public.user_roles set role='${role}' where user_id='${USER}';
  insert into public.radar_config(key,value) values('categories','[{"id":"tools","name":"Tools"}]')
    on conflict(key) do update set value=excluded.value;
  insert into public.feature_registry(key,core,default_on) values('excel_import',false,true)
    on conflict(key) do nothing;
  insert into public.feature_flags(key,enabled) values('excel_import',true)
    on conflict(key) do update set enabled=true;
  set local role authenticated;
  select set_config('request.jwt.claims','{"sub":"${USER}","role":"authenticated","aal":"aal2"}',true)`;
const editor = seed("editor");
const admin = seed("admin");

const item = (overrides: Record<string, string>) => {
  const base: Record<string, string> = {
    id: "wrv-test",
    name: "WRV test",
    ring: "adopt",
    quadrant: "tools",
  };
  return `'${JSON.stringify({ ...base, ...overrides })}'::jsonb`;
};
const create = (overrides: Record<string, string>) =>
  `select public.radar_mutate_item('create', ${item(overrides)}, null, 'write-validation test', 'manage')`;

describe.skipIf(!isolated)("radar write validation on disposable database", () => {
  test("a valid create still works", async () => {
    const r = await sql(`${editor}; ${create({})}`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain('"operation": "create"');
  });

  test("over-long name is rejected", async () => {
    const r = await sql(`${editor}; ${create({ name: "n".repeat(121) })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("field_too_long: name");
  });

  test("over-long description and optional columns are rejected", async () => {
    const r = await sql(`${editor}; ${create({ description: "d".repeat(5001) })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("field_too_long: description");
    const r2 = await sql(`${editor}; ${create({ whenToUse: "w".repeat(2001) })}`);
    expect(r2.ok).toBe(false);
    expect(r2.out).toContain("field_too_long: whenToUse");
  });

  test("dangerous link schemes and credentials are rejected", async () => {
    for (const [field, value] of [
      ["documentationUrl", "javascript:alert(1)"],
      ["documentationUrl", "http://example.com"],
      ["documentationUrl", "https://user:pass@example.com"],
      ["adrUrl", "data:text/html,x"],
    ] as const) {
      const r = await sql(`${editor}; ${create({ [field]: value })}`);
      expect(r.ok).toBe(false);
      expect(r.out).toContain(`invalid_link: ${field}`);
    }
  });

  test("bad review date is rejected", async () => {
    const r = await sql(`${editor}; ${create({ nextReviewDate: "March 2027" })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("invalid_field: nextReviewDate");
  });

  test("tag count and tag length are capped", async () => {
    const manyTags = JSON.stringify(Array.from({ length: 31 }, (_, i) => `t${i}`));
    const r = await sql(
      `${editor}; select public.radar_mutate_item('create', '${JSON.stringify({ id: "wrv-test", name: "WRV test", ring: "adopt", quadrant: "tools" })}'::jsonb || '{"tags":${manyTags}}'::jsonb, null, 't', 'manage')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("too_many_tags");
    const longTag = JSON.stringify(["t".repeat(61)]);
    const r2 = await sql(
      `${editor}; select public.radar_mutate_item('create', '${JSON.stringify({ id: "wrv-test", name: "WRV test", ring: "adopt", quadrant: "tools" })}'::jsonb || '{"tags":${longTag}}'::jsonb, null, 't', 'manage')`,
    );
    expect(r2.ok).toBe(false);
    expect(r2.out).toContain("invalid_tag");
  });

  test("history is capped at 50 entries", async () => {
    const hist = JSON.stringify(
      Array.from({ length: 51 }, () => ({ date: "2026-01-01", ring: "adopt" })),
    );
    const r = await sql(
      `${editor}; select public.radar_mutate_item('create', '${JSON.stringify({ id: "wrv-test", name: "WRV test", ring: "adopt", quadrant: "tools" })}'::jsonb || '{"history":${hist}}'::jsonb, null, 't', 'manage')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("history_too_long");
  });

  test("replace_all enforces the 120-char name limit (the old mismatch)", async () => {
    const items = JSON.stringify([
      { id: "wrv-long", name: "n".repeat(121), ring: "adopt", quadrant: "tools" },
    ]);
    const r = await sql(
      `${admin}; select public.radar_replace_all('replace_all', '${items}'::jsonb, null, null, 'wrv-key-longname')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("field_too_long: name");
  });

  test("replace_all rejects a payload over 4 MB", async () => {
    const big =
      "(select jsonb_agg(jsonb_build_object('id','wrv-'||g,'name','n','ring','adopt','quadrant','tools','description',repeat('d',3000))) from generate_series(1,1500) g)";
    const r = await sql(
      `${admin}; select public.radar_replace_all('replace_all', ${big}, null, null, 'wrv-key-bigpayload')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("payload_too_large");
  });

  test("replace_all rejects bad links too", async () => {
    const items = JSON.stringify([
      {
        id: "wrv-link",
        name: "WRV link",
        ring: "adopt",
        quadrant: "tools",
        documentationUrl: "javascript:alert(1)",
      },
    ]);
    const r = await sql(
      `${admin}; select public.radar_replace_all('replace_all', '${items}'::jsonb, null, null, 'wrv-key-badlink')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("invalid_link: documentationUrl");
  });

  test("import_batch surfaces field violations as row failures and changes nothing", async () => {
    const items = JSON.stringify([
      { id: "wrv-imp", name: "n".repeat(121), ring: "adopt", quadrant: "tools" },
    ]);
    const r = await sql(
      `${editor}; select public.radar_import_batch('merge', '${items}'::jsonb, 'write-validation test')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("import_failed");
    expect(r.out).toContain("field_too_long: name");
  });

  test("clients cannot call the validator directly", async () => {
    const r = await sql(`${editor}; select public.radar_validate_item_fields('{}')`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied for function radar_validate_item_fields");
  });
});
