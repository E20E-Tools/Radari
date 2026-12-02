import { describe, expect, test } from "bun:test";
import { stopServer } from "../../scripts/isolated-browser-run";
import { join } from "node:path";
import { isDisposableDatabase } from "../../scripts/disposable-db";

// Never inherit a hosted database connection: this suite only runs inside db-test.ts.
const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
const editor = "12121212-1212-4212-8212-121212121212";
const viewer = "13131313-1313-4313-8313-131313131313";
const seed = `
insert into auth.users(id,email) values ('${editor}','editor@u12.invalid'), ('${viewer}','viewer@u12.invalid');
update public.user_roles set role='editor' where user_id='${editor}';
insert into public.radar_config(key,value) values ('categories','[{"id":"tools","name":"Tools"},{"id":"data","name":"Data"}]'),('settings','{}');`;
const as = (id = editor) =>
  `set local role authenticated; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated","aal":"aal1"}',true);`;
const item = (id = "u12-item", quadrant = "tools", ring = "trial") =>
  JSON.stringify({
    id,
    name: id,
    quadrant,
    ring,
    status: "no-change",
    tags: [],
    nameAr: "",
    descriptionAr: "",
    rationaleAr: "",
    description: "Acceptance fixture",
    rationale: "Isolated test",
    history: [],
    license: "MIT",
    documentationUrl: "https://example.org/u12",
  });
const sqlJson = (value: string) => `'${value.replaceAll("'", "''")}'::jsonb`;
const mutate = (op: string, data = item(), rev = "null", reason = "U12 test") =>
  `select public.radar_mutate_item('${op}',${sqlJson(data)},${rev},'${reason}','manage');`;
const batch = (mode: string, rows: string[]) =>
  `select public.radar_import_batch('${mode}',${sqlJson(`[${rows.join(",")}]`)},'U12 import');`;
const assert = (condition: string) =>
  `do $$ begin if not (${condition}) then raise exception 'U12 assertion failed'; end if; end $$;`;

// Compare complete rows, including revisions, public projection and audit/snapshot data.
const checkpoint = `reset role; create temporary table u12_before as select
  (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_items t) items,
  (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_items_public t) projection,
  (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_change_events t) events,
  (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_snapshots t) snapshots;`;
const unchanged = `reset role; ${assert(`(select
  items = (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_items t) and
  projection = (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_items_public t) and
  events = (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_change_events t) and
  snapshots = (select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.radar_snapshots t)
  from u12_before)`)}`;
const failsAtomically = (call: string, error = "import_failed") =>
  `do $$ begin ${call} raise exception 'expected import failure'; exception when others then
  if SQLERRM <> '${error}' then raise; end if; end $$;`;
const deniesMutation = (op: string, data: string, error = "not_authorized") =>
  `do $$ begin perform public.radar_mutate_item('${op}',${sqlJson(data)},1,'U12 permissions','manage');
  raise exception 'expected permission denial'; exception when others then
  if SQLSTATE <> '42501' or SQLERRM <> '${error}' then raise; end if; end $$;`;

async function run(body: string) {
  if (!isolated) throw new Error("U12 requires the disposable database runner");
  const p = Bun.spawn(
    ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${seed} ${body} rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, text: out + err };
}
async function succeeds(body: string) {
  const r = await run(body);
  expect(r.text).not.toContain("U12 assertion failed");
  expect(r.ok).toBe(true);
}

describe.skipIf(!isolated)("U12 editor acceptance — disposable database only", () => {
  test("create persists full fields and records the real editor", () =>
    succeeds(
      `${as()} ${mutate("create")} ${assert(`(select data->>'license'='MIT' and revision=1 from public.radar_items where id='u12-item')`)} ${assert(`exists(select 1 from public.radar_change_events where item_id='u12-item' and actor='${editor}' and operation='create')`)}`,
    ));
  test("edit persists fields and increments the revision", () =>
    succeeds(
      `${as()} ${mutate("create")} ${mutate("update", item().replace("Acceptance fixture", "Edited fixture"), "1")} ${assert(`(select data->>'description'='Edited fixture' and revision=2 from public.radar_items where id='u12-item')`)}`,
    ));
  test("stale save is refused", async () => {
    const r = await run(`${as()} ${mutate("create")} ${mutate("update", item(), "0")}`);
    expect(r.ok).toBe(false);
    expect(r.text).toContain("stale_revision");
  });
  for (const operation of ["update", "delete"])
    test(`stale ${operation} preserves the winning editor revision, projection and audit`, () =>
      succeeds(`${as()} ${mutate("create")} reset role; update public.user_roles set role='editor' where user_id='${viewer}';
        ${as(viewer)} ${mutate("update", item().replace("Acceptance fixture", "Winning editor value"), "1")}
        ${checkpoint} ${as()}
        ${failsAtomically(`perform public.radar_mutate_item('${operation}',${sqlJson(operation === "delete" ? '{"id":"u12-item"}' : item())},1,'U12 stale test','manage');`, "stale_revision")}
        ${unchanged} ${assert(`exists(select 1 from public.radar_items where id='u12-item' and revision=2 and data->>'description'='Winning editor value')`)}`));
  test("move requires a meaningful reason", async () => {
    const r = await run(
      `${as()} ${mutate("create")} ${mutate("update", item("u12-item", "tools", "assess"), "1", "")}`,
    );
    expect(r.ok).toBe(false);
    expect(r.text).toContain("reason_required");
  });
  test("move derives status/history and updates public projection", () =>
    succeeds(
      `${as()} ${mutate("create")} ${mutate("update", item("u12-item", "tools", "assess"), "1")} ${assert(`(select data->>'status'='moved-out' and jsonb_array_length(data->'history')=2 from public.radar_items where id='u12-item')`)} reset role; set local role anon; ${assert(`(select data->>'ring'='assess' from public.radar_items_public where id='u12-item')`)}`,
    ));
  test("delete removes the public row and preserves its audit tombstone", () =>
    succeeds(
      `${as()} ${mutate("create")} ${mutate("delete", '{"id":"u12-item"}', "1")} ${assert(`not exists(select 1 from public.radar_items where id='u12-item')`)} ${assert(`exists(select 1 from public.radar_change_events where item_id='u12-item' and operation='delete' and before->>'license'='MIT' and reason='U12 test')`)} reset role; set local role anon; ${assert(`not exists(select 1 from public.radar_items_public where id='u12-item')`)}`,
    ));
  test("delete without a reason is refused", async () => {
    const r = await run(
      `${as()} ${mutate("create")} ${mutate("delete", '{"id":"u12-item"}', "1", "")}`,
    );
    expect(r.ok).toBe(false);
    expect(r.text).toContain("reason_required");
  });
  test("add import skips existing items and preserves a snapshot", () =>
    succeeds(
      `${as()} ${mutate("create")} ${batch("add", [item(), item("u12-new")])} ${assert(`(select count(*)=2 from public.radar_items)`)} reset role; ${assert(`exists(select 1 from public.radar_snapshots where operation='import_add' and item_count=1)`)}`,
    ));
  test("update import changes matched items only", () =>
    succeeds(
      `${as()} ${mutate("create")} ${batch("update", [item().replace("MIT", "Apache-2.0"), item("u12-unmatched")])} ${assert(`(select count(*)=1 from public.radar_items)`)} ${assert(`(select data->>'license'='Apache-2.0' from public.radar_items where id='u12-item')`)}`,
    ));
  test("merge import adds and updates together", () =>
    succeeds(
      `${as()} ${mutate("create")} ${batch("merge", [item().replace("MIT", "Apache-2.0"), item("u12-new")])} ${assert(`(select count(*)=2 from public.radar_items)`)} ${assert(`(select revision=2 from public.radar_items where id='u12-item')`)}`,
    ));
  test("invalid batch rolls back rows, snapshots and change events", () =>
    succeeds(
      `${as()} ${mutate("create")} do $$ begin perform public.radar_import_batch('merge',${sqlJson(`[${item().replace("MIT", "Apache-2.0")},${item("u12-bad", "unknown")}]`)},'U12 import'); raise exception 'expected import failure'; exception when others then if SQLERRM <> 'import_failed' then raise; end if; end $$; ${assert(`(select count(*)=1 from public.radar_items)`)} ${assert(`(select data->>'license'='MIT' and revision=1 from public.radar_items where id='u12-item')`)} reset role; ${assert(`(select count(*)=0 from public.radar_snapshots)`)} ${assert(`(select count(*)=1 from public.radar_change_events)`)}`,
    ));
  for (const op of ["create", "delete", "import"])
    test(`viewer cannot ${op}`, async () => {
      const r = await run(
        `${as()} ${mutate("create")} ${as(viewer)} ${op === "import" ? batch("add", [item("u12-new")]) : mutate(op, op === "delete" ? '{"id":"u12-item"}' : item("u12-new"), "1")}`,
      );
      expect(r.ok).toBe(false);
      expect(r.text).toContain("not_authorized");
    });
  test("out-of-scope import rolls back permitted sibling rows", () =>
    succeeds(
      `insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools'); ${as()} do $$ begin perform public.radar_import_batch('add',${sqlJson(`[${item("u12-ok")},${item("u12-denied", "data")}]`)},'U12 import'); raise exception 'expected import failure'; exception when others then if SQLERRM <> 'import_failed' then raise; end if; end $$; ${assert(`(select count(*)=0 from public.radar_items)`)} reset role; ${assert(`(select count(*)=0 from public.radar_snapshots)`)}`,
    ));
  for (const mode of ["add", "update", "merge"])
    test(`${mode} failure restores complete rows, revisions, projection, audit and snapshots`, () => {
      const first = mode === "add" ? item("u12-new") : item().replace("MIT", "Apache-2.0");
      const bad = mode === "update" ? item("u12-second", "unknown") : item("u12-bad", "unknown");
      return succeeds(`${as()} ${mutate("create")} ${mutate("create", item("u12-second"))}
        ${checkpoint} ${as()} ${failsAtomically(`perform public.radar_import_batch('${mode}',${sqlJson(`[${first},${bad}]`)},'U12 import');`)} ${unchanged}`);
    });
  test("quadrant denial rolls back an earlier update and permits a corrected retry", () =>
    succeeds(`${as()} ${mutate("create")} reset role;
      insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');
      ${checkpoint} ${as()}
      ${failsAtomically(`perform public.radar_import_batch('merge',${sqlJson(`[${item().replace("MIT", "Apache-2.0")},${item("u12-denied", "data")}]`)},'U12 import');`)}
      ${unchanged} ${as()} ${batch("merge", [item().replace("MIT", "Apache-2.0"), item("u12-retry")])}
      ${assert(`(select data->>'license'='Apache-2.0' and revision=2 from public.radar_items where id='u12-item')`)}
      ${assert(`(select count(*)=2 from public.radar_items)`)} reset role;
      ${assert(`(select count(*)=1 from public.radar_snapshots)`)}
      ${assert(`(select count(*)=3 from public.radar_change_events)`)}
      ${assert(`(select count(*)=2 from public.radar_items_public)`)}`));
  for (const [label, mode, data, error] of [
    ["invalid mode", "invalid", `[${item()}]`, "invalid_mode"],
    ["non-array payload", "add", "{}", "invalid_items"],
    ["empty batch", "add", "[]", "invalid_items"],
    [
      "missing id after valid row",
      "add",
      `[${item("u12-new")},${JSON.stringify({ name: "Missing id" })}]`,
      "import_failed",
    ],
    [
      "missing name after valid row",
      "add",
      `[${item("u12-new")},${item("u12-bad").replace('"name":"u12-bad"', '"name":""')}]`,
      "import_failed",
    ],
    [
      "invalid ring after valid row",
      "add",
      `[${item("u12-new")},${item("u12-bad", "tools", "invalid")}]`,
      "import_failed",
    ],
  ])
    test(`${label} leaves the entire previous state unchanged`, () =>
      succeeds(`${as()} ${mutate("create")} ${checkpoint} ${as()}
        ${failsAtomically(`perform public.radar_import_batch('${mode}',${sqlJson(data)},'U12 import');`, error)} ${unchanged}`));
  test("viewer-denied import preserves all previous data and side effects", () =>
    succeeds(`${as()} ${mutate("create")} ${checkpoint} ${as(viewer)}
      ${failsAtomically(`perform public.radar_import_batch('merge',${sqlJson(`[${item().replace("MIT", "Apache-2.0")},${item("u12-new")}]`)},'U12 import');`, "not_authorized")} ${unchanged}`));
  for (const op of ["create", "update"]) {
    const data = op === "create" ? item("u12-new") : item().replace("MIT", "Apache-2.0");
    for (const role of ["viewer", "no-role"])
      test(`${role} cannot ${op}; rows, public data and audit remain unchanged`, () =>
        succeeds(`${as()} ${mutate("create")} reset role;
          ${role === "no-role" ? `delete from public.user_roles where user_id='${viewer}';` : ""}
          ${checkpoint} ${as(viewer)} ${deniesMutation(op, data)} ${unchanged}`));
    test(`anonymous cannot ${op} through the mutation function`, () =>
      succeeds(`${as()} ${mutate("create")} ${checkpoint}
        set local role anon; set local request.jwt.claims='{}';
        do $$ begin perform public.radar_mutate_item('${op}',${sqlJson(data)},1,'U12 permissions','manage');
          raise exception 'expected permission denial'; exception when insufficient_privilege then null; end $$;
        ${unchanged}`));
    test(`demoted editor immediately loses ${op} permission despite retained quadrant assignment`, () =>
      succeeds(`${as()} ${mutate("create")} reset role;
        insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');
        update public.user_roles set role='viewer' where user_id='${editor}';
        ${checkpoint} ${as()} ${deniesMutation(op, data)} ${unchanged}`));
    test(`authenticated connection without identity cannot ${op}`, () =>
      succeeds(`${as()} ${mutate("create")} ${checkpoint}
        set local role authenticated; set local request.jwt.claims='{}';
        ${deniesMutation(op, data)} ${unchanged}`));
    test(`revoked Tools access immediately blocks ${op} with the same identity`, () =>
      succeeds(`${as()} ${mutate("create")} reset role;
        insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','data');
        ${checkpoint} ${as()} ${deniesMutation(op, data, "quadrant_not_allowed")} ${unchanged}`));
    test(`admin can ${op} in Data despite a Tools-only quadrant row`, () =>
      succeeds(`${as()} ${mutate("create", item("u12-data", "data"))} reset role;
        update public.user_roles set role='admin' where user_id='${editor}';
        insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');
        ${as()} ${mutate(op, item(op === "create" ? "u12-new" : "u12-data", "data"), "1")}
        ${assert(`(select revision=${op === "create" ? 1 : 2} from public.radar_items where id='${op === "create" ? "u12-new" : "u12-data"}')`)}`));
    test(`Tools-scoped editor can ${op} within Tools with attributed audit`, () =>
      succeeds(`${as()} ${mutate("create")} reset role;
        insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');
        ${as()} ${mutate(op, data, "1")}
        ${assert(`exists(select 1 from public.radar_change_events where item_id='${op === "create" ? "u12-new" : "u12-item"}' and actor='${editor}' and operation='${op}')`)}
        ${assert(`(select revision=${op === "create" ? 1 : 2} from public.radar_items where id='${op === "create" ? "u12-new" : "u12-item"}')`)}`));
    test(`Tools-scoped editor cannot ${op} in Data; full state is preserved`, () =>
      succeeds(`${as()} ${mutate("create", item("u12-data", "data"))} reset role;
        insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');
        ${checkpoint} ${as()}
        ${deniesMutation(op, item(op === "create" ? "u12-new" : "u12-data", "data").replace("MIT", "Apache-2.0"), "quadrant_not_allowed")}
        ${unchanged}`));
    for (const role of ["editor", "admin"])
      test(`${role} without scope restrictions can ${op} in Data`, () =>
        succeeds(`${as()} ${mutate("create", item("u12-data", "data"))} reset role;
          update public.user_roles set role='${role}' where user_id='${editor}';
          ${as()} ${mutate(op, item(op === "create" ? "u12-new" : "u12-data", "data").replace("MIT", "Apache-2.0"), "1")}
          ${assert(`(select data->>'license'='Apache-2.0' and revision=${op === "create" ? 1 : 2} from public.radar_items where id='${op === "create" ? "u12-new" : "u12-data"}')`)}`));
  }
  for (const [from, to] of [
    ["tools", "data"],
    ["data", "tools"],
  ])
    test(`Tools-only editor cannot move ${from} to ${to}, even through update`, () =>
      succeeds(`${as()} ${mutate("create", item("u12-move", from))} reset role;
        insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');
        ${checkpoint} ${as()} ${deniesMutation("update", item("u12-move", to), "quadrant_not_allowed")} ${unchanged}`));
  for (const source of ["modal", "detail", "manage"])
    test(`${source} source cannot bypass viewer update permission`, () =>
      succeeds(`${as()} ${mutate("create")} ${checkpoint} ${as(viewer)}
        ${failsAtomically(`perform public.radar_mutate_item('update',${sqlJson(item())},1,'U12 permissions','${source}');`, "not_authorized")} ${unchanged}`));
  for (const role of ["viewer", "no-role", "demoted-editor"])
    test(`${role} cannot delete; complete data and audit remain unchanged`, () =>
      succeeds(`${as()} ${mutate("create")} reset role;
        ${role === "no-role" ? `delete from public.user_roles where user_id='${viewer}';` : ""}
        ${role === "demoted-editor" ? `update public.user_roles set role='viewer' where user_id='${editor}';` : ""}
        ${checkpoint} ${as(role === "demoted-editor" ? editor : viewer)}
        ${deniesMutation("delete", '{"id":"u12-item"}')} ${unchanged}`));
  test("anonymous cannot delete through the mutation function", () =>
    succeeds(`${as()} ${mutate("create")} ${checkpoint}
      set local role anon; set local request.jwt.claims='{}';
      do $$ begin perform public.radar_mutate_item('delete','{"id":"u12-item"}',1,'U12 deletion','manage');
      raise exception 'expected permission denial'; exception when insufficient_privilege then null; end $$; ${unchanged}`));
  test("authenticated connection without identity cannot delete", () =>
    succeeds(`${as()} ${mutate("create")} ${checkpoint}
      set local role authenticated; set local request.jwt.claims='{}';
      ${deniesMutation("delete", '{"id":"u12-item"}')} ${unchanged}`));
  for (const quadrant of ["tools", "data"])
    test(`Tools-only editor ${quadrant === "tools" ? "can" : "cannot"} delete in ${quadrant}`, () =>
      succeeds(`${as()} ${mutate("create", item("u12-item", quadrant))} reset role;
        insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');
        ${checkpoint} ${as()}
        ${
          quadrant === "data"
            ? `${deniesMutation("delete", '{"id":"u12-item"}', "quadrant_not_allowed")} ${unchanged}`
            : `${mutate("delete", '{"id":"u12-item"}', "1")} reset role;
             ${assert(`not exists(select 1 from public.radar_items where id='u12-item')`)}
             ${assert(`not exists(select 1 from public.radar_items_public where id='u12-item')`)}
             ${assert(`exists(select 1 from public.radar_change_events where item_id='u12-item' and operation='delete' and actor='${editor}' and before->>'license'='MIT')`)}`
        }`));
  test("revoked quadrant permission prevents deletion without changing any state", () =>
    succeeds(`${as()} ${mutate("create")} reset role;
      insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','data');
      ${checkpoint} ${as()} ${deniesMutation("delete", '{"id":"u12-item"}', "quadrant_not_allowed")} ${unchanged}`));
  for (const role of ["admin", "editor"])
    test(`${role} can delete Data with unrestricted access and preserve the tombstone`, () =>
      succeeds(`${as()} ${mutate("create", item("u12-item", "data"))} reset role;
        update public.user_roles set role='${role}' where user_id='${editor}';
        ${role === "admin" ? `insert into public.editor_quadrants(user_id,quadrant) values ('${editor}','tools');` : ""}
        ${as()} ${mutate("delete", '{"id":"u12-item"}', "1")} reset role;
        ${assert(`not exists(select 1 from public.radar_items where id='u12-item')`)}
        ${assert(`not exists(select 1 from public.radar_items_public where id='u12-item')`)}
        ${assert(`exists(select 1 from public.radar_change_events where item_id='u12-item' and operation='delete' and actor='${editor}' and before->>'quadrant'='data')`)}`));
  test("new editor item is public immediately but internal ownership and security remain private", () =>
    succeeds(`${as()} ${mutate("create", JSON.stringify({ ...JSON.parse(item()), champion: "U12 internal owner", teams: ["U12 private team"], securityStatus: "U12 private security", notes: "U12 private note" }))}
      reset role; set local role anon;
      ${assert(`exists(select 1 from public.radar_items_public where id='u12-item' and data->>'name'='u12-item' and data->>'license'='MIT' and not data ?| array['champion','teams','securityStatus','notes'])`)}`));
  test("editor detail edit replaces the previous public value immediately", () =>
    succeeds(`${as()} ${mutate("create")} ${mutate("update", item().replace("Acceptance fixture", "U12 public edit"), "1")}
      reset role; set local role anon;
      ${assert(`exists(select 1 from public.radar_items_public where id='u12-item' and data->>'description'='U12 public edit')`)}`));
  for (const mode of ["add", "update", "merge"])
    test(`${mode} import exposes exactly the committed rows to anonymous readers`, () =>
      succeeds(`${as()} ${mutate("create")} ${batch(mode, [item().replace("MIT", "Apache-2.0"), item("u12-public-new")])}
        reset role; set local role anon;
        ${assert(`exists(select 1 from public.radar_items_public where id='u12-item' and data->>'license'='${mode === "add" ? "MIT" : "Apache-2.0"}')`)}
        ${assert(`(select count(*)=${mode === "update" ? 1 : 2} from public.radar_items_public)`)}
        ${assert(`${mode === "update" ? "not " : ""}exists(select 1 from public.radar_items_public where id='u12-public-new' and data->>'name'='u12-public-new')`)}`));
  test("browser save/delete/import publishes to an independent visitor; denied changes remain unpublished", async () => {
    // Own framework dev server: the shared preview runtime does not pass the per-request
    // CSP nonce into SSR, so its inline bootstrap scripts are blocked and nothing hydrates.
    // Isolated env and blocked proxies keep server-side code away from any hosted backend.
    const cwd = join(import.meta.dir, "../..");
    const env = {
      ...process.env,
      VITE_SUPABASE_URL: "https://u12-isolated-local.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_u12_local_only",
      VITE_SUPABASE_PROJECT_ID: "u12",
      SUPABASE_URL: "http://127.0.0.1:54998",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_u12_local_only",
      SUPABASE_SERVICE_ROLE_KEY: "u12-not-a-real-key",
      HTTP_PROXY: "http://127.0.0.1:9",
      HTTPS_PROXY: "http://127.0.0.1:9",
      NO_PROXY: "localhost,127.0.0.1",
      U12_APP_URL: "http://localhost:8092",
    };
    const server = Bun.spawn(
      [
        "bun",
        "--bun",
        "node_modules/.bin/vite",
        "dev",
        "--host",
        "localhost",
        "--port",
        "8092",
        "--strictPort",
      ],
      { cwd, env, stdout: "ignore", stderr: "ignore" },
    );
    try {
      let ready = false;
      for (let i = 0; i < 90 && !ready; i++) {
        try {
          ready = (await fetch(`${env.U12_APP_URL}/auth`, { signal: AbortSignal.timeout(3000) }))
            .ok;
        } catch {
          await Bun.sleep(1000);
        }
      }
      expect(ready).toBe(true);
      const p = Bun.spawn(["python3", "-u", "scripts/u12-browser.py"], {
        cwd,
        env,
        stdout: "pipe",
        stderr: "pipe",
      });
      const deadline = setTimeout(() => p.kill(), 840000);
      const [out, err, code] = await Promise.all([
        new Response(p.stdout).text(),
        new Response(p.stderr).text(),
        p.exited,
      ]);
      clearTimeout(deadline);
      console.log(out);
      if (code !== 0) console.error(err);
      expect(code).toBe(0);
    } finally {
      await stopServer(server);
    }
  }, 960000);
});
