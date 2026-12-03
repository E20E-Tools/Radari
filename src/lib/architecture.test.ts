import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import {
  ARCHITECTURE_LIMITS,
  buildSnapshotData,
  cleanCatalog,
  compareForeignKeys,
  configuredServices,
  deploymentInfo,
  driftKey,
  needsFirstRun,
  SCHEDULED_JOBS,
  snapshotSummary,
} from "./architecture.shared";
import { dispatchDiagramsWorkflow, rebuildTarget } from "./architecture-rebuild.server";
import { MANAGE_SECTIONS, SETTING_INDEX } from "./manage-sections";
import { FEATURES } from "./features";

const SECRET = "sk-live-0123456789abcdefSECRET";
const catalog = {
  postgres: "17.4",
  tables: [
    { schema: "public", name: "radar_items", rows: 120.4 },
    { schema: "auth", name: "users", rows: -1 },
    { schema: "public", name: "bad name<script>", rows: 3 },
  ],
  foreign_keys: [
    { from: "public.user_roles", columns: ["user_id"], to: "auth.users", on_delete: "cascade" },
    { from: "public.x", columns: ['a"b'], to: "public.y", on_delete: "cascade" },
    { from: "public.<img>", columns: ["id"], to: "public.y", on_delete: "cascade" },
  ],
};

describe("architecture snapshot", () => {
  test("keeps only well-formed names and clamps counts", () => {
    const c = cleanCatalog(catalog);
    expect(c.tables).toEqual([
      { schema: "public", name: "radar_items", rows: 120 },
      { schema: "auth", name: "users", rows: 0 },
    ]);
    expect(c.foreign_keys).toHaveLength(1);
    expect(cleanCatalog({ postgres: "<b>" }).postgres).toBe("unknown");
    expect(cleanCatalog(null)).toEqual({ postgres: "unknown", tables: [], foreign_keys: [] });
  });

  test("services are booleans and secret values never enter a snapshot", () => {
    const env = {
      VERCEL: "1",
      VERCEL_DEPLOYMENT_ID: "dpl_123",
      GROQ_API_KEY: SECRET,
      RESEND_API_KEY: SECRET,
      CRON_SECRET: SECRET,
      SUPABASE_SERVICE_ROLE_KEY: SECRET,
    };
    const data = buildSnapshotData(catalog, env, "b1");
    expect(JSON.stringify(data)).not.toContain(SECRET);
    expect(Object.values(data.services).every((v) => typeof v === "boolean")).toBe(true);
    expect(data.services["AI provider key"]).toBe(true);
    expect(data.services["Slack webhook"]).toBe(false);
    expect(configuredServices({ RESEND_API_KEY: "  " })["Email (Resend)"]).toBe(false);
  });

  test("deployment ids for Vercel and for an own server", () => {
    expect(
      deploymentInfo(
        {
          VERCEL: "1",
          VERCEL_DEPLOYMENT_ID: "dpl_9",
          VERCEL_GIT_COMMIT_SHA: "abcdef1234",
          VERCEL_ENV: "production",
          VERCEL_REGION: "iad1",
        },
        "b",
      ),
    ).toEqual({
      platform: "vercel",
      id: "dpl_9",
      commit: "abcdef1234",
      environment: "production",
      region: "iad1",
      build: "b",
    });
    const own = deploymentInfo({ GIT_COMMIT_SHA: "c0ffee" }, "b7");
    expect(own).toMatchObject({
      platform: "node",
      id: "build-b7",
      commit: "c0ffee",
      environment: "self-hosted",
    });
    expect(deploymentInfo({ RADAR_DEPLOYMENT_ID: "site-a" }, "b").id).toBe("site-a");
  });

  test("first run only when this deployment has none", () => {
    expect(needsFirstRun(null, "d1", false)).toBe(true);
    expect(needsFirstRun(null, "d1", true)).toBe(false);
    expect(needsFirstRun({ deployment_id: "d0" }, "d1", false)).toBe(true);
  });

  test("compares live foreign keys with the drawn ones", () => {
    const live = [
      { from: "public.a", columns: ["b_id"], to: "public.b", on_delete: "cascade" },
      { from: "public.c", columns: ["a_id"], to: "public.a", on_delete: "no action" },
    ];
    const drawn = [
      { from: "public.a", columns: ["b_id"], to: "public.b" },
      { from: "public.old", columns: ["a_id"], to: "public.a" },
    ];
    expect(compareForeignKeys(live, drawn)).toEqual({
      onlyLive: ["public.c(a_id)->public.a"],
      onlyDrawn: ["public.old(a_id)->public.a"],
    });
  });

  test("only keys from schema public are compared; auth and storage keys are not drift", () => {
    const live = [
      { from: "public.a", columns: ["u"], to: "auth.users", on_delete: "cascade" },
      { from: "auth.sessions", columns: ["user_id"], to: "auth.users", on_delete: "cascade" },
      {
        from: "storage.objects",
        columns: ["bucket_id"],
        to: "storage.buckets",
        on_delete: "no action",
      },
    ];
    expect(
      compareForeignKeys(live, [{ from: "public.a", columns: ["u"], to: "auth.users" }]),
    ).toEqual({
      onlyLive: [],
      onlyDrawn: [],
    });
  });

  test("the drawn diagram matches the migrations, including the newest tables", () => {
    const drawn = JSON.parse(readFileSync("diagrams/database-schema-fks.json", "utf8")) as {
      from: string;
    }[];
    const froms = new Set(drawn.map((f) => f.from));
    for (const t of [
      "public.request_comments",
      "public.ai_dashboard_panel_pins",
      "public.architecture_snapshots",
    ])
      expect(froms.has(t)).toBe(true);
    const stats = JSON.parse(readFileSync("diagrams/database-schema-stats.json", "utf8"));
    expect(stats.through_migration).toBeGreaterThanOrEqual(167);
    const drawnTables = new Set(drawn.flatMap((f) => [f.from, (f as { to: string }).to]));
    const unlinked = Object.values(stats.unlinked as Record<string, string[]>).flat();
    expect(unlinked.length).toBeGreaterThan(0);
    for (const name of unlinked) expect(drawnTables.has(`public.${name}`)).toBe(false);
    const meta = JSON.parse(readFileSync("diagrams/diagrams-meta.json", "utf8"));
    expect(meta.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test("drift key is stable, order-free and changes with the set", () => {
    const a = driftKey({ onlyLive: ["x", "y"], onlyDrawn: ["z"] });
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    expect(driftKey({ onlyLive: ["y", "x"], onlyDrawn: ["z"] })).toBe(a);
    expect(driftKey({ onlyLive: ["x"], onlyDrawn: ["y", "z"] })).not.toBe(a);
  });

  test("history counts cover schema public only and ignore bad row counts", () => {
    expect(
      snapshotSummary({
        tables: [
          { schema: "public", name: "a", rows: 10 },
          { schema: "public", name: "b", rows: Number.NaN },
          { schema: "auth", name: "users", rows: 99 },
        ],
        foreignKeys: [
          { from: "public.a", columns: ["b"], to: "public.b", on_delete: "cascade" },
          { from: "auth.x", columns: ["u"], to: "auth.users", on_delete: "cascade" },
        ],
      }),
    ).toEqual({ tables: 2, rows: 10, foreignKeys: 1 });
    expect(snapshotSummary(null)).toEqual({ tables: 0, rows: 0, foreignKeys: 0 });
  });

  test("jobs list comes from the feature registry", () => {
    expect(SCHEDULED_JOBS.some((j) => j.path === "/api/public/jobs/architecture-snapshot")).toBe(
      true,
    );
    const settings = FEATURES.find((f) => f.key === "settings_access");
    expect(settings?.core).toBe(true);
    expect(settings?.serverFns).toEqual(
      expect.arrayContaining(["getArchitecture", "refreshArchitecture", "rebuildDiagrams"]),
    );
    expect(ARCHITECTURE_LIMITS).toEqual({ manualPerHour: 6, rebuildPerHour: 3 });
  });
});

describe("diagram rebuild (GitHub workflow_dispatch)", () => {
  test("needs a token and a well-formed repository and branch", () => {
    expect(rebuildTarget({})).toBeNull();
    expect(rebuildTarget({ GITHUB_DIAGRAMS_TOKEN: "t" })).toEqual({
      token: "t",
      repo: "E20E-Tools/tech-radar-v2",
      ref: "main",
    });
    expect(
      rebuildTarget({ GITHUB_DIAGRAMS_TOKEN: "t", GITHUB_DIAGRAMS_REPO: "a/b/../c" }),
    ).toBeNull();
    expect(rebuildTarget({ GITHUB_DIAGRAMS_TOKEN: "t", GITHUB_DIAGRAMS_REF: "x..y" })).toBeNull();
  });

  test("calls only api.github.com and never returns the token", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = (status: number) =>
      (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(null, { status });
      }) as unknown as typeof fetch;
    const env = { GITHUB_DIAGRAMS_TOKEN: SECRET };
    expect(await dispatchDiagramsWorkflow(env, ok(204))).toEqual({ ok: true });
    expect(calls[0]?.url).toBe(
      "https://api.github.com/repos/E20E-Tools/tech-radar-v2/actions/workflows/architecture-diagrams.yml/dispatches",
    );
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ ref: "main" });
    const refused = await dispatchDiagramsWorkflow(env, ok(403));
    expect(refused).toEqual({ ok: false, error: "github_refused" });
    const down = await dispatchDiagramsWorkflow(env, (async () => {
      throw new Error("down");
    }) as unknown as typeof fetch);
    expect(JSON.stringify(down)).not.toContain(SECRET);
    expect(await dispatchDiagramsWorkflow({}, ok(204))).toEqual({
      ok: false,
      error: "not_configured",
    });
  });
});

describe("Architecture tab files", () => {
  test("registered under System health for admins and findable in search", () => {
    const health = MANAGE_SECTIONS.find((s) => s.id === "health");
    expect(health?.tabs?.some((t) => t.id === "architecture")).toBe(true);
    expect(SETTING_INDEX.some((e) => e.section === "health" && e.tab === "architecture")).toBe(
      true,
    );
  });

  test("every diagram the tab imports exists", () => {
    for (const name of [
      "system-architecture",
      "request-flow",
      "database-schema",
      "complexity-hotspots",
    ]) {
      for (const ext of ["mmd", "svg", "png"])
        expect(existsSync(`diagrams/${name}.${ext}`)).toBe(true);
      expect(readFileSync(`diagrams/${name}.svg`, "utf8")).not.toContain("<script");
    }
    for (const f of [
      "code-graph.html",
      "code-graph-report.md",
      "code-graph-stats.json",
      "database-schema-stats.json",
      "database-schema-fks.json",
      "ARCHITECTURE.md",
    ])
      expect(existsSync(`diagrams/${f}`)).toBe(true);
  });

  test("committed diagram files carry no machine paths", () => {
    for (const f of ["code-graph.html", "code-graph-report.md", "complexity-hotspots.mmd"]) {
      const text = readFileSync(`diagrams/${f}`, "utf8");
      expect(text).not.toMatch(/[A-Z]:[\\/](Users|AI)[\\/]/);
      expect(text).not.toContain("/home/runner/");
    }
  });

  test("workflow opens a pull request and never pushes to main", () => {
    const wf = readFileSync(".github/workflows/architecture-diagrams.yml", "utf8");
    expect(wf).toContain("workflow_dispatch:");
    expect(wf).toContain('cron: "37 4 1 * *"');
    expect(wf).toContain('paths-ignore: ["diagrams/**"]');
    expect(wf).toContain("branch=chore/architecture-diagrams");
    expect(wf).not.toMatch(/git push[^\n]*\bmain\b/);
  });

  test("staged drift notice SQL is service-role only and in-app only", () => {
    const sql = readFileSync("supabase/pending/0168_architecture_drift_notice.sql", "utf8");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.architecture_drift_notice(text, integer) FROM PUBLIC, anon, authenticated;",
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.architecture_drift_notice(text, integer) TO service_role;",
    );
    expect(sql).toContain("SET search_path TO 'public', 'pg_temp'");
    expect(sql).toContain("'not_requested'");
  });

  test("snapshot job is POST-only like the other jobs", () => {
    const job = readFileSync("src/routes/api/public/jobs/architecture-snapshot.ts", "utf8");
    expect(job).toContain("POST: async");
    expect(job).not.toContain("GET:");
    expect(job).toContain("authenticateCronRequest(request)");
  });

  test("snapshot SQL limits access", () => {
    const sql = readFileSync("drizzle/migrations/0167_architecture_snapshots.sql", "utf8");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.architecture_catalog() FROM PUBLIC, anon, authenticated;",
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.architecture_catalog() TO service_role;",
    );
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql.match(/SET search_path TO [^\n]*'pg_temp'/g)?.length).toBe(2);
  });
});
