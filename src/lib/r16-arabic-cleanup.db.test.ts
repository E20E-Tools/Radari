// R16 Arabic leftovers cleanup (rehearsal). Each scenario runs only in disposable local Postgres.
// Verifies: sanitize_radar_item drops *Ar keys, radar_mutate_item/technology_request_apply
// stop writing noteAr, the one-time mirror refresh drops Ar keys, and stored data is untouched.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("R16 tests require the disposable database runner");
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${body}; rollback;`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: (out + err).trim() };
}

const E = "e1600000-0000-4000-8000-000000000001";
const user = `insert into auth.users(id, email, aud, role, instance_id) values ('${E}', 'e@r16.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'); update public.user_roles set role='editor' where user_id='${E}'`;
const asEditor = `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${E}","role":"authenticated"}', true)`;
const cats = `insert into public.radar_config(key, value) values ('categories', '[{"id":"tools"}]') on conflict (key) do update set value = excluded.value`;
const check = (condition: string) =>
  `do $$ begin if not (${condition}) then raise exception 'r16 assertion failed'; end if; end $$`;

describe.skipIf(!isolated)("R16 Arabic leftovers cleanup", () => {
  test("sanitize drops Ar keys and keeps English fields", async () => {
    const r = await run(
      `${check(`
      (select public.sanitize_radar_item('{"id":"x","name":"N","nameAr":"عارب","badge":"b","badgeAr":"ب","description":"d","descriptionAr":"و","rationale":"r","rationaleAr":"م","tags":["t"],"pos":{"x":1,"y":2}}'::jsonb)
       = '{"id":"x","name":"N","badge":"b","description":"d","rationale":"r","tags":["t"],"pos":{"x":1,"y":2},"history":[]}'::jsonb)`)}`,
    );
    expect(r.out).not.toContain("r16 assertion failed");
    expect(r.ok).toBe(true);
  });

  test("sanitize still strips invalid rings and non-https documentation URLs", async () => {
    const r = await run(
      `${check(`
      (select public.sanitize_radar_item('{"id":"x","name":"N","ring":"bogus","documentationUrl":"http://evil.example","tags":"notarray"}'::jsonb)
       = '{"id":"x","name":"N","tags":[],"history":[]}'::jsonb)`)}`,
    );
    expect(r.out).not.toContain("r16 assertion failed");
    expect(r.ok).toBe(true);
  });

  test("create writes history note without noteAr", async () => {
    const r = await run(`${user}; ${cats}; ${asEditor};
      select public.radar_mutate_item('create','{"id":"r16-c","name":"New","ring":"adopt","quadrant":"tools"}',null,'first add','manage');
      ${check(`(select data->'history'->0 ? 'note' and not (data->'history'->0 ? 'noteAr') from public.radar_items where id='r16-c')`)}`);
    expect(r.out).not.toContain("r16 assertion failed");
    expect(r.ok).toBe(true);
  });

  test("move appends history without noteAr and keeps old noteAr entries intact", async () => {
    const r = await run(`${user}; ${cats};
      insert into public.radar_items(id, data, sort) values ('r16-m', '{"id":"r16-m","name":"M","ring":"adopt","quadrant":"tools","history":[{"date":"2026-01-01","ring":"adopt","note":"old","noteAr":"قديم"}]}', 1);
      ${asEditor}; select public.radar_mutate_item('update','{"id":"r16-m","name":"M","ring":"trial","quadrant":"tools"}',1,'ring move','manage');
      ${check(`(select data->'history'->1 ? 'note' and not (data->'history'->1 ? 'noteAr') and data->'history'->0->>'noteAr' = 'قديم' from public.radar_items where id='r16-m')`)}`);
    expect(r.out).not.toContain("r16 assertion failed");
    expect(r.ok).toBe(true);
  });

  test("request apply writes history event without noteAr", async () => {
    const r = await run(`${user}; ${cats};
      insert into public.radar_items(id, data, sort) values ('r16-r', '{"id":"r16-r","name":"R","ring":"adopt","quadrant":"tools"}', 1);
      insert into public.technology_requests(user_id, kind, item_id, payload)
        values ('${E}', 'move', 'r16-r', '{"ring":"trial","fromRing":"adopt","quadrant":"tools","reason":"better fit"}');
      ${asEditor}; select public.technology_request_apply((select id from public.technology_requests where item_id='r16-r'));
      ${check(`(select data->'history'->0 ? 'note' and not (data->'history'->0 ? 'noteAr') from public.radar_items where id='r16-r')`)}`);
    expect(r.out).not.toContain("r16 assertion failed");
    expect(r.ok).toBe(true);
  });

  test("request apply create does not duplicate name/description into Ar fields", async () => {
    const r = await run(`${user}; ${cats};
      insert into public.technology_requests(user_id, kind, payload)
        values ('${E}', 'add', '{"name":"Fresh","quadrant":"tools","ring":"assess","reason":"try it","description":"d"}');
      ${asEditor}; select public.technology_request_apply((select id from public.technology_requests where kind='add'));
      ${check(`(select not (data ? 'nameAr') and not (data ? 'descriptionAr') and not (data ? 'rationaleAr') and data->>'name' = 'Fresh' from public.radar_items where data->>'name' = 'Fresh')`)}`);
    expect(r.out).not.toContain("r16 assertion failed");
    expect(r.ok).toBe(true);
  });

  test("mirror refresh drops Ar keys from public rows without touching stored items", async () => {
    const r = await run(`${user}; ${cats};
      insert into public.radar_items(id, data, sort) values ('r16-p', '{"id":"r16-p","name":"P","nameAr":"ب","ring":"adopt","quadrant":"tools","descriptionAr":"و"}', 1);
      select public.radar_refresh_public();
      ${check(`(select not (data ? 'nameAr') and not (data ? 'descriptionAr') and data->>'name' = 'P' from public.radar_items_public where id='r16-p')`)};
      ${check(`(select data->>'nameAr' = 'ب' from public.radar_items where id='r16-p')`)}`);
    expect(r.out).not.toContain("r16 assertion failed");
    expect(r.ok).toBe(true);
  });
});
