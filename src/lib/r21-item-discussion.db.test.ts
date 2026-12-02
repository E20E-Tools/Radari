// R21 item discussion (rehearsal). Runs only in disposable local Postgres.
import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";

const isolated =
  isDisposableDatabase(process.env) && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB;
async function run(body: string) {
  if (!isolated) throw new Error("R21 tests require the disposable database runner");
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

const A = "a2100000-0000-4000-8000-000000000001"; // admin
const V = "a2100000-0000-4000-8000-000000000002"; // signed-in, no role row (viewer)
const W = "a2100000-0000-4000-8000-000000000003"; // another signed-in user
const users = `insert into auth.users(id, email, aud, role, instance_id) values
  ('${A}', 'admin@r21.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('${V}', 'viewer@r21.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('${W}', 'other@r21.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
  update public.user_roles set role='admin' where user_id='${A}';
  delete from public.user_roles where user_id in ('${V}','${W}');
  insert into public.radar_items(id, data, sort) values
  ('r21-tech', '{"name":"R21 Tech","ring":"assess","quadrant":"tools","techChampion":"champ"}', 1)`;
const as = (id: string) =>
  `set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${id}","role":"authenticated","aal":"aal2"}', true)`;

describe.skipIf(!isolated)("R21 item discussion", () => {
  test("signed-in user without a role row posts and reads; anonymous cannot read", async () => {
    const r = await run(`${users}; ${as(V)};
      select public.item_comment_add('r21-tech', 'Is this production ready?', null);
      select count(*) from public.item_comments where item_id='r21-tech';`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("1");
    const anon = await run(`${users};
      set local role anon; select count(*) from public.item_comments;`);
    expect(anon.ok).toBe(false);
    expect(anon.out).toContain("permission denied");
  });

  test("body limits and unknown technology are rejected", async () => {
    const r = await run(`${users}; ${as(V)};
      select public.item_comment_add('r21-tech', '', null);`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("1-2000 characters");
    const unknown = await run(`${users}; ${as(V)};
      select public.item_comment_add('no-such-tech', 'hello', null);`);
    expect(unknown.ok).toBe(false);
    expect(unknown.out).toContain("unknown technology");
  });

  test("replies nest one level only and need a visible parent", async () => {
    const r = await run(`${users}; ${as(V)};
      with t as (select public.item_comment_add('r21-tech', 'top', null) as id),
           r as (select public.item_comment_add('r21-tech', 'reply', (select id from t)) as id)
      select public.item_comment_add('r21-tech', 'nested', (select id from r));`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("invalid reply target");
  });

  test("author edits within 15 minutes; others cannot edit", async () => {
    const r = await run(`${users}; ${as(V)};
      with c as (select public.item_comment_add('r21-tech', 'first draft', null) as id)
      select public.item_comment_edit((select id from c), 'revised');
      select body, edited_at is not null from public.item_comments where body='revised';`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("revised|t");
    const other = await run(`${users}; ${as(V)};
      with c as (select public.item_comment_add('r21-tech', 'mine', null) as id)
      select id from c;
      ${as(W)};
      select public.item_comment_edit((select id from public.item_comments where body='mine'), 'hijack');`);
    expect(other.ok).toBe(false);
    expect(other.out).toContain("only the author can edit");
  });

  test("viewer cannot hide; admin hides with reason and it disappears for others", async () => {
    const deny = await run(`${users}; ${as(V)};
      with c as (select public.item_comment_add('r21-tech', 'question', null) as id)
      select public.item_comment_hide((select id from c), 'spam');`);
    expect(deny.ok).toBe(false);
    expect(deny.out).toContain("admins only");
    const hide = await run(`${users}; ${as(V)};
      select public.item_comment_add('r21-tech', 'question', null);
      ${as(A)};
      select public.item_comment_hide((select id from public.item_comments where body='question'), 'off-topic spam');
      reset role; ${as(W)};
      select count(*) from public.item_comments where body='question';`);
    expect(hide.ok).toBe(true);
    expect(hide.out).toContain("0");
  });

  test("author still reads own hidden comment; admin unhides with audit", async () => {
    const r = await run(`${users}; ${as(V)};
      select public.item_comment_add('r21-tech', 'question', null);
      ${as(A)};
      select public.item_comment_hide((select id from public.item_comments where body='question'), 'under review');
      reset role; ${as(V)};
      select count(*) from public.item_comments where body='question';
      reset role; ${as(A)};
      select public.item_comment_unhide((select id from public.item_comments where body='question'));
      select count(*) from public.admin_activity where action like 'item_comment.%';`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("1");
    expect(r.out).toContain("2");
  });

  test("rate limit allows 10 posts per hour and blocks the 11th", async () => {
    const posts = Array.from(
      { length: 10 },
      (_, i) => `select public.item_comment_add('r21-tech', 'q${i}', null);`,
    ).join("\n");
    const r = await run(`${users}; ${as(V)}; ${posts}
      select public.item_comment_add('r21-tech', 'one too many', null);`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("rate limit");
  });

  test("followers are notified of new top-level questions, not their own", async () => {
    const r = await run(`${users};
      insert into public.user_follows(user_id, item_ids) values ('${W}', '{r21-tech}'), ('${V}', '{r21-tech}');
      ${as(V)};
      select public.item_comment_add('r21-tech', 'follower test', null);
      reset role;
      select user_id, kind from public.notifications order by user_id;`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain(`${W}|discussion`);
    expect(r.out).not.toContain(`${V}|discussion`);
  });

  test("mentioning the tech champion notifies the resolved account", async () => {
    const champ = "a2100000-0000-4000-8000-000000000004";
    const r = await run(`${users};
      insert into auth.users(id, email, aud, role, instance_id) values
      ('${champ}', 'champ@r21.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
      ${as(V)};
      select public.item_comment_add('r21-tech', '@champ can you confirm?', null);
      reset role;
      select count(*) from public.notifications where user_id='${champ}' and kind='discussion';`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("1");
  });

  test("champion names with % or _ match literally, not as wildcards", async () => {
    const champ = "a2100000-0000-4000-8000-000000000005";
    const r = await run(`${users};
      update public.radar_items set data = data || '{"techChampion":"_hamp"}' where id='r21-tech';
      insert into auth.users(id, email, aud, role, instance_id) values
      ('${champ}', '_hamp@r21.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
      ${as(V)};
      select public.item_comment_add('r21-tech', '@champ wildcard probe', null);
      select public.item_comment_add('r21-tech', '@_hamp literal mention', null);
      reset role;
      select 'mentions=' || count(*) from public.notifications where user_id='${champ}';`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("mentions=1");
  });

  test("notifications leave the legacy Arabic title blank", async () => {
    const r = await run(`${users};
      insert into public.user_follows(user_id, item_ids) values ('${W}', '{r21-tech}');
      ${as(V)};
      select public.item_comment_add('r21-tech', 'blank legacy title', null);
      reset role;
      select 'ar=[' || title_ar || '] en=' || title_en from public.notifications where user_id='${W}';
      select 'payload=[' || (payload->>'title_ar') || ']' from public.notification_outbox where kind='discussion';`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("ar=[] en=New question on r21-tech");
    expect(r.out).toContain("payload=[]");
  });

  test("author names are only returned for authors of readable comments", async () => {
    const r = await run(`${users};
      ${as(V)}; select public.item_comment_add('r21-tech', 'visible author', null);
      reset role; ${as(W)};
      select 'names=' || count(*) from public.comment_authors(array['${V}','${A}']::uuid[]);`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("names=1");
  });

  test("feature defaults keep every live key and add discussion once", async () => {
    const r = await run(`${users};
      select 'dupes=' || count(*) - count(distinct key) from public.feature_registry_defaults;
      select 'disc=' || count(*) from public.feature_registry_defaults where key='discussion';
      select 'missing=' || count(*) from public.feature_registry r
        where not exists (select 1 from public.feature_registry_defaults d where d.key=r.key);`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("dupes=0");
    expect(r.out).toContain("disc=1");
    expect(r.out).toContain("missing=0");
  });

  test("direct table writes are denied for signed-in users", async () => {
    const r = await run(`${users}; ${as(V)};
      insert into public.item_comments(item_id, user_id, body) values ('r21-tech', '${V}', 'bypass');`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });

  test("discussion feature switch is registered, on, and signed_in audience", async () => {
    const r = await run(`${users};
      select enabled, audience from public.feature_flags where key='discussion';`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain("t|signed_in");
  });
});
