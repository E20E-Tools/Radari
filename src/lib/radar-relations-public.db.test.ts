import { describe, expect, test } from "bun:test";

const isolated = Boolean(
  process.env.RADAR_DISPOSABLE_DB && process.env.PGHOST === process.env.RADAR_DISPOSABLE_DB,
);

async function psql(sql: string) {
  const p = Bun.spawn(["psql", "-v", "ON_ERROR_STOP=1", "-At"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  p.stdin.write(sql);
  p.stdin.end();
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  return { out, err, code };
}

const SETUP = `BEGIN;
  INSERT INTO public.radar_items_public(id, data) VALUES
    ('a','{}'),('b','{}'),('c','{}');
  INSERT INTO public.technology_stewardship(item_id, owner_team, dependencies, relations) VALUES
    ('a','Secret team',ARRAY['b','hidden'],
     '[{"target":"b","type":"depends_on","note":"private note"},
       {"target":"c","type":"replaces","note":"private"},
       {"target":"a","type":"integrates_with","note":""},
       {"target":"b","type":"bogus","note":""},
       "not-an-object"]'),
    ('hidden','',ARRAY['a'],'[]'),
    ('c','',ARRAY[]::text[],'[{"target":"b","type":"integrates_with","note":"x"}]');
`;

describe.skipIf(!isolated)("public relationship lines (0095)", () => {
  test("visitors get only source/target/type between public technologies; rehearsal rolls back", async () => {
    const r = await psql(`${SETUP}
      SET LOCAL ROLE anon;
      SELECT 'edges:' || string_agg(source||'>'||target||':'||type, ',' ORDER BY source, target, type)
        FROM public.radar_relations_public();
      -- The table itself stays private to visitors (RLS: role holders only).
      SELECT 'stewardship_rows:' || count(*) FROM public.technology_stewardship;
      RESET ROLE;
      SELECT 'outcols:' || array_to_string(proargnames, ',') FROM pg_proc WHERE proname='radar_relations_public';
      SELECT 'definer:' || prosecdef::text || ':' || array_to_string(proconfig, ';') FROM pg_proc WHERE proname='radar_relations_public';
      ROLLBACK;
      SELECT 'leftover:' || count(*) FROM public.technology_stewardship WHERE item_id IN ('a','c','hidden');`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    // Hidden technology, self link and invalid type are dropped; legacy dependency merges once.
    expect(r.out).toContain("edges:a>b:depends_on,a>c:replaces,c>b:integrates_with\n");
    expect(r.out).toContain("stewardship_rows:0");
    expect(r.out).toContain("outcols:source,target,type\n");
    expect(r.out).toContain("definer:true:search_path=public, pg_temp");
    expect(r.out).not.toContain("private");
    expect(r.out).toContain("leftover:0");
  });

  test("turning the Dependency map feature off hides every line", async () => {
    const r = await psql(`${SETUP}
      INSERT INTO public.feature_flags(key, enabled) VALUES ('dependencies', false)
        ON CONFLICT (key) DO UPDATE SET enabled = false;
      SET LOCAL ROLE anon;
      SELECT 'count:' || count(*) FROM public.radar_relations_public();
      ROLLBACK;`);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.out).toContain("count:0");
  });
});
