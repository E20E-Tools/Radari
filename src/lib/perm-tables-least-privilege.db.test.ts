import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { isIsolatedDb } from "../../scripts/isolated-browser-run";

const sql = (name: string) => readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
const base = ["0099_perm_foundation", "0100_perm_user_groups", "0101_perm_groups_matrix"]
  .map((name) => sql(`drizzle/migrations/${name}.sql`))
  .join("\n");
const hardening = sql("drizzle/migrations/0105_perm_tables_least_privilege.sql");
test.skipIf(!isIsolatedDb())(
  "F15 removes platform defaults without changing rows or policies",
  async () => {
    const p = Bun.spawn(
      [
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-At",
        "-c",
        `begin;
    ${base};
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;
    CREATE TEMP TABLE before_perm AS SELECT t.table_name,
      (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) c FROM public.%I', t.table_name), false, true, '')))[1]::text cnt,
      query_to_xml(format($q$SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text),'')) digest FROM public.%I t$q$, t.table_name), false, true, '')::text digest
      FROM information_schema.tables t WHERE t.table_schema='public' AND t.table_name LIKE 'perm\\_%' ESCAPE '\\';
    CREATE TEMP TABLE before_policies AS SELECT * FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'perm\\_%' ESCAPE '\\';
    ${hardening};
    SELECT 'bad_acl:' || count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'perm\\_%' ESCAPE '\\'
      AND (has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
        OR has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
        OR NOT has_table_privilege('authenticated',c.oid,'SELECT')
        OR NOT has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES'));
    SELECT 'bad_seq:' || count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='S' AND c.relname LIKE 'perm\\_%' ESCAPE '\\'
      AND (has_sequence_privilege('anon',c.oid,'USAGE,SELECT,UPDATE') OR has_sequence_privilege('authenticated',c.oid,'USAGE,SELECT,UPDATE'));
    SELECT 'changed_rows:' || count(*) FROM before_perm b WHERE b.digest <> query_to_xml(format($q$SELECT md5(coalesce(string_agg(to_jsonb(t)::text,'' ORDER BY to_jsonb(t)::text),'')) digest FROM public.%I t$q$, b.table_name), false, true, '')::text;
    SELECT 'changed_policies:' || count(*) FROM ((SELECT * FROM before_policies EXCEPT SELECT * FROM pg_policies) UNION ALL (SELECT * FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'perm\\_%' ESCAPE '\\' EXCEPT SELECT * FROM before_policies)) diff;
    rollback;`,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    expect(err).toBe("");
    expect(code).toBe(0);
    for (const label of ["bad_acl", "bad_seq", "changed_rows", "changed_policies"])
      expect(out).toContain(`${label}:0`);
  },
);
