import { describe, expect, test } from "bun:test";

// 0141: a move keeps the newest 50 history entries instead of failing at the limit, ignores
// client-sent history, and dates the new entry with the Riyadh calendar day.
const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);
async function sql(q: string) {
  if (!isolated) throw new Error("Disposable database required");
  const p = Bun.spawn(
    ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin; ${q}; rollback;`],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}

const USER = "abab0141-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const fifty = JSON.stringify(
  Array.from({ length: 50 }, (_, i) => ({
    date: `2020-01-${String((i % 28) + 1).padStart(2, "0")}`,
    ring: i % 2 ? "trial" : "assess",
    note: `entry ${i + 1}`,
  })),
);
const sixty = JSON.stringify(
  Array.from({ length: 60 }, (_, i) => ({ date: "2021-01-01", ring: "hold", note: `client ${i}` })),
);
const setup = `
  insert into auth.users(id,email,aud,role) values ('${USER}','cap@example.invalid','authenticated','authenticated') on conflict(id) do nothing;
  update public.user_roles set role='admin' where user_id='${USER}';
  insert into public.radar_config(key,value) values('categories','[{"id":"tools","name":"Tools"}]') on conflict(key) do update set value=excluded.value;
  insert into public.radar_items(id, data, sort) values ('cap-item', jsonb_build_object('id','cap-item','name','Cap item','ring','trial','quadrant','tools','status','no-change','tags','[]'::jsonb,'description','','rationale','','history','${fifty}'::jsonb), 0);
  set local role authenticated;
  select set_config('request.jwt.claims','{"sub":"${USER}","role":"authenticated","aal":"aal2"}',true)`;
const move = (history: string) =>
  `select public.radar_mutate_item('update', jsonb_build_object('id','cap-item','name','Cap item','ring','hold','quadrant','tools','tags','[]'::jsonb,'description','','rationale','','history','${history}'::jsonb), (select revision from public.radar_items where id='cap-item'), 'Ready for wide use', 'manage') is not null`;
const check = `reset role; select jsonb_array_length(data->'history') || '|' || (data->'history'->0->>'note') || '|' || (data->'history'->-1->>'ring') || '|' || (data->'history'->-1->>'note') || '|' || ((data->'history'->-1->>'date') = to_char(now() at time zone 'Asia/Riyadh','YYYY-MM-DD')) from public.radar_items where id='cap-item'`;

describe.skipIf(!isolated)("movement history cap and Riyadh dates", () => {
  test("the 51st move keeps the newest 50 entries and a Riyadh date", async () => {
    const r = await sql(`${setup}; ${move(fifty)}; ${check}`);
    if (!r.ok) console.log(r.out.slice(0, 800));
    expect(r.ok).toBe(true);
    expect(r.out).toContain("50|entry 2|hold|Ready for wide use|true");
  });
  test("client-sent history (even over the limit) is ignored", async () => {
    const r = await sql(`${setup}; ${move(sixty)}; ${check}`);
    if (!r.ok) console.log(r.out.slice(0, 800));
    expect(r.ok).toBe(true);
    expect(r.out).toContain("50|entry 2|hold|Ready for wide use|true");
  });
  test("helper keeps order and short arrays", async () => {
    const r = await sql(
      `select public.history_keep_latest('[1,2,3,4]'::jsonb, 2)::text || '|' || public.history_keep_latest('[1]'::jsonb, 2)::text || '|' || public.history_keep_latest('null'::jsonb)::text`,
    );
    expect(r.out).toContain("[3, 4]|[1]|[]");
  });
});
