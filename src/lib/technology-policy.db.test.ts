import { describe, expect, test } from "bun:test";
import { isDisposableDatabase } from "../../scripts/disposable-db";
const isolated =
  process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB && isDisposableDatabase(process.env);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  O = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const actor = (id: string) =>
  `set local role authenticated;select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',true)`;
const user = (id: string, role: string) =>
  `insert into auth.users(id,email,aud,role,instance_id) values('${id}','${id}@policy.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'); update public.user_roles set role='${role}' where user_id='${id}'`;
const seed = `${user(A, "admin")};${user(E, "editor")};${user(O, "viewer")};${user(C, "viewer")};
insert into public.radar_config(key,value) values('categories','[{"id":"tools"},{"id":"data"}]') on conflict(key) do update set value=excluded.value;
insert into public.radar_items(id,data,sort) values('policy-item','{"id":"policy-item","name":"Policy","quadrant":"tools","ring":"trial","status":"new","history":[],"license":"MIT","securityStatus":"Pending review"}',1);
insert into public.technology_access_state(item_id,owner_id,created_on) values('policy-item','${O}','2026-08-31');
insert into public.editor_quadrants(user_id,quadrant) values('${E}','tools');
insert into public.technology_cybersecurity_grants(user_id,granted_by) values('${C}','${A}')`;
async function run(sql: string) {
  if (!isolated) throw new Error("Disposable database required");
  const p = Bun.spawn(
    ["psql", "-v", "ON_ERROR_STOP=1", "-At", "-c", `begin;${seed};${sql};rollback;`],
    { stdout: "pipe", stderr: "pipe" },
  );
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { ok: code === 0, out: out + err };
}
const patch = (p: object) =>
  `select public.technology_patch('policy-item','${JSON.stringify(p)}',1,'Policy test')`;
describe.skipIf(!isolated)("technology policy rehearsal", () => {
  test("ordinary create records authenticated creator and current date", async () => {
    const r = await run(
      `${actor(E)};select public.radar_mutate_item('create','{"id":"new-policy","name":"New","quadrant":"tools","ring":"trial","license":"Commercial","securityStatus":"Pending review","nextReviewDate":"2027-05-05"}',null,'created','modal');reset role;select json_build_object('creator',creator_id,'owner',owner_id,'date',created_on=current_date) from public.technology_access_state where item_id='new-policy'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain('"creator" : "' + E + '"');
    expect(r.out).toContain('"owner" : "' + E + '"');
    expect(r.out).toContain('"date" : true');
  });
  test("owner saves through existing mutation entry point", async () => {
    const r = await run(
      `${actor(O)};select public.radar_mutate_item('update',(select data from public.radar_items where id='policy-item')||'{"name":"Owner saved"}',1,'save','modal')`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("Owner saved");
  });
  test("import cannot fabricate creator provenance", async () => {
    const r = await run(
      `${actor(A)};select public.radar_mutate_item('create','{"id":"imported","name":"Imported","quadrant":"tools","ring":"trial","license":"Commercial"}',null,'import','import');reset role;select json_build_object('fabricated',count(*)) from public.technology_access_state where item_id='imported' and (owner_id is not null or creator_id is not null or created_on is not null)`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain('"fabricated" : 0');
  });
  test("new technologies require a license category", async () => {
    const r = await run(
      `${actor(A)};select public.radar_mutate_item('create','{"id":"no-license","name":"No license","quadrant":"tools","ring":"trial"}',null,'create','modal')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("license_choice_required");
  });
  test("Modify create cannot mark cybersecurity Approved", async () => {
    const r = await run(
      `${actor(E)};select public.radar_mutate_item('create','{"id":"approved","name":"Denied","quadrant":"tools","ring":"trial","license":"Opensource","securityStatus":"Approved"}',null,'create','modal')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("cybersecurity_approver_required");
  });
  test("review completion advances baseline and creates a receipt", async () => {
    const r = await run(
      `${actor(O)};select public.review_complete('policy-item','Completed actual review');reset role;select json_build_object('baseline',last_reviewed=current_date,'bounded',next_review<=(current_date+interval '6 months')::date,'receipts',(select count(*) from public.technology_review_receipts where item_id='policy-item')) from public.technology_stewardship where item_id='policy-item'`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain('"baseline" : true');
    expect(r.out).toContain('"bounded" : true');
    expect(r.out).toContain('"receipts" : 1');
  });
  test("direct completion cannot forge a receipt", async () => {
    const r = await run(
      `insert into public.technology_stewardship(item_id) values('policy-item');${actor(A)};reset role;update public.technology_stewardship set last_reviewed=current_date where item_id='policy-item'`,
    );
    expect(r.ok).toBe(false);
  });
  test("metadata saves do not reset review baseline", async () => {
    const r = await run(
      `${actor(O)};${patch({ name: "Metadata only" })};select public.technology_policy_status()`,
    );
    expect(r.ok).toBe(true);
    expect(r.out).toContain("2026-08-31");
    expect(r.out).toContain("2027-02-28");
  });
  test("out-of-quadrant Modify cannot complete reviews", async () => {
    const r = await run(
      `delete from public.editor_quadrants where user_id='${E}';${actor(E)};select public.review_complete('policy-item','Not authorized')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("not_authorized");
  });
  test("out-of-quadrant Modify cannot write stewardship", async () => {
    const r = await run(
      `delete from public.editor_quadrants where user_id='${E}';${actor(E)};select public.stewardship_upsert('policy-item','{}',0,'reason')`,
    );
    expect(r.ok).toBe(false);
  });
  test("owner can schedule stewardship within six months", async () => {
    const r = await run(
      `${actor(O)};select public.stewardship_upsert('policy-item','{"next_review":"2027-02-28"}',0,'schedule review')`,
    );
    expect(r.ok).toBe(true);
  });
  test("stewardship cannot schedule beyond six months", async () => {
    const r = await run(
      `${actor(A)};select public.stewardship_upsert('policy-item','{"next_review":"2027-03-01"}',0,'schedule review')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("review_exceeds_six_months");
  });
  test("review extension enforces six months", async () => {
    const r = await run(
      `insert into public.technology_stewardship(item_id,next_review) values('policy-item','2026-12-01');${actor(A)};select public.review_extend('policy-item','2027-03-01','documented reason')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("review_exceeds_six_months");
  });
  test("assessment dates cannot exceed six months", async () => {
    const r = await run(
      `${actor(A)};select public.assessment_upsert('policy-item','Reviewed rationale','[]','2027-03-01','{}',null)`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("review_exceeds_six_months");
  });
  test("configured review cycles cannot exceed six months", async () => {
    const r = await run(`${actor(A)};select public.review_cycle_set('adopt','normal',365)`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("review_cycle_exceeds_six_months");
  });

  test("owner can update metadata preserving legacy license", async () => {
    const r = await run(`${actor(O)};${patch({ description: "Owner update" })}`);
    expect(r.ok).toBe(true);
    expect(r.out).toContain('"license": "MIT"');
  });
  test("owner cannot approve cybersecurity", async () => {
    const r = await run(`${actor(O)};${patch({ securityStatus: "Approved" })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("technology_field_not_allowed");
  });
  test("delegate can approve only cybersecurity", async () => {
    const r = await run(`${actor(C)};${patch({ securityStatus: "Approved" })}`);
    expect(r.ok).toBe(true);
  });
  test("delegate cannot smuggle metadata into approval", async () => {
    const r = await run(`${actor(C)};${patch({ securityStatus: "Approved", name: "Smuggled" })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("technology_field_not_allowed");
  });
  test("Modify cannot approve without separate cybersecurity grant", async () => {
    const r = await run(`${actor(E)};${patch({ securityStatus: "Approved" })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("cybersecurity_approver_required");
  });
  test("Modify may edit assigned quadrant", async () => {
    expect((await run(`${actor(E)};${patch({ name: "Scoped edit" })}`)).ok).toBe(true);
  });
  test("Modify cannot move to unassigned quadrant", async () => {
    const r = await run(`${actor(E)};${patch({ quadrant: "data" })}`);
    expect(r.ok).toBe(false);
  });
  test("no quadrant assignments means no general editing", async () => {
    const r = await run(
      `delete from public.editor_quadrants where user_id='${E}';${actor(E)};${patch({ name: "Denied" })}`,
    );
    expect(r.ok).toBe(false);
  });
  test("owner cannot self-assign another owner", async () => {
    const r = await run(`${actor(O)};select public.technology_owner_set('policy-item','${E}')`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("Admins only");
  });
  test("admin may transfer ownership", async () => {
    expect(
      (await run(`${actor(A)};select public.technology_owner_set('policy-item','${E}')`)).ok,
    ).toBe(true);
  });
  test("revoked delegate loses approval rights immediately", async () => {
    const r = await run(
      `delete from public.technology_cybersecurity_grants where user_id='${C}';${actor(C)};${patch({ securityStatus: "Approved" })}`,
    );
    expect(r.ok).toBe(false);
  });
  test("existing licenses are not silently classified", async () => {
    expect((await run(`${actor(A)};${patch({ license: "Apache-2.0" })}`)).ok).toBe(false);
  });
  for (const license of ["Commercial", "Opensource"])
    test(`accepts ${license}`, async () => {
      expect((await run(`${actor(A)};${patch({ license })}`)).ok).toBe(true);
    });
  test("review date exactly six calendar months is allowed", async () => {
    expect((await run(`${actor(A)};${patch({ nextReviewDate: "2027-02-28" })}`)).ok).toBe(true);
  });
  test("one day beyond six calendar months is rejected", async () => {
    const r = await run(`${actor(A)};${patch({ nextReviewDate: "2027-03-01" })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("review_exceeds_six_months");
  });
  test("missing creation/review baseline fails closed", async () => {
    const r = await run(
      `update public.technology_access_state set created_on=null where item_id='policy-item';${actor(A)};${patch({ nextReviewDate: "2026-12-01" })}`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("review_baseline_missing");
  });
  test("stale revision cannot overwrite metadata", async () => {
    const r = await run(
      `${actor(O)};select public.technology_patch('policy-item','{"name":"Stale"}',0,'test')`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("stale_revision");
  });
  test("protected history is not editable", async () => {
    const r = await run(`${actor(O)};${patch({ history: [] })}`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("protected_field");
  });
  test("direct table edits remain denied", async () => {
    const r = await run(
      `${actor(A)};update public.radar_items set data=data||'{"securityStatus":"Approved"}' where id='policy-item'`,
    );
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });
  test("delegate cannot grant own cybersecurity rights", async () => {
    const r = await run(`${actor(C)};select public.technology_cybersecurity_set('${O}',true)`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("Admins only");
  });
});

describe.skipIf(!isolated)("technology tables least privilege (staged hardening)", () => {
  const last = (o: string) =>
    o
      .trim()
      .split(/\r?\n/)
      .filter((l) => !/^(BEGIN|ROLLBACK|INSERT|UPDATE|SET|RESET)\b/.test(l))
      .pop() ?? "";
  const T = [
    "technology_access_state",
    "technology_cybersecurity_grants",
    "technology_review_receipts",
  ];
  const priv = (role: string, table: string, p: string) =>
    `select has_table_privilege('${role}','public.${table}','${p}')`;
  for (const role of ["anon", "authenticated"])
    for (const table of T)
      for (const p of ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "TRIGGER", "REFERENCES"])
        test(`${role} has no ${p} on ${table}`, async () => {
          const r = await run(priv(role, table, p));
          expect(r.ok).toBe(true);
          expect(last(r.out)).toBe("f");
        });
  test("authenticated keeps SELECT on access state and grants; receipts are service-only", async () => {
    const r = await run(
      `select ${T.map((t) => `has_table_privilege('authenticated','public.${t}','SELECT')`).join(",")}, has_table_privilege('anon','public.technology_access_state','SELECT')`,
    );
    expect(last(r.out)).toBe("t|t|f|f");
  });
  test("receipts sequence is service-only", async () => {
    const r = await run(
      `select has_sequence_privilege('authenticated','public.technology_review_receipts_id_seq','USAGE'), has_sequence_privilege('anon','public.technology_review_receipts_id_seq','UPDATE'), has_sequence_privilege('service_role','public.technology_review_receipts_id_seq','USAGE')`,
    );
    expect(last(r.out)).toBe("f|f|t");
  });
  test("authenticated TRUNCATE is refused and rows survive", async () => {
    const r = await run(`${actor(E)};truncate public.technology_access_state`);
    expect(r.ok).toBe(false);
    expect(r.out).toContain("permission denied");
  });
  test("service_role keeps full table access", async () => {
    const r = await run(
      `select ${T.map((t) => `has_table_privilege('service_role','public.${t}','INSERT,SELECT,UPDATE,DELETE')`).join(",")}`,
    );
    expect(last(r.out)).toBe("t|t|t");
  });
});
