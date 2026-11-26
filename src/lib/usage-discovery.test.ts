import { describe, expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runUsageDiscovery } from "./usage-discovery.server";
import {
  isValidTokenSecret,
  normalizeAlias,
  reposFor,
  requestSearch,
  suggestedName,
  usageDrift,
  type UsageReport,
  type UsageTechnology,
} from "./usage-discovery";

type Call = { name: string; args: Record<string, unknown> };

function fakeDb(claims: unknown[], opts: { storeError?: string } = {}) {
  const calls: Call[] = [];
  const queue = [...claims];
  const db = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "usage_scan_claim") return { data: queue.shift() ?? null, error: null };
      if (name === "usage_scan_store_repo")
        return opts.storeError
          ? { data: null, error: { message: opts.storeError } }
          : { data: 1, error: null };
      if (name === "usage_scan_finish") return { data: { removed: 0 }, error: null };
      return { data: null, error: { message: "unexpected" } };
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

const claim = (known: Record<string, string | null> = {}) => ({
  org_id: "00000000-0000-4000-8000-000000000001",
  org: "acme",
  token_secret: "USAGE_GITHUB_TOKEN",
  lease: "00000000-0000-4000-8000-0000000000aa",
  known,
});

const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

function fakeGitHub(routes: Record<string, () => Response>) {
  const seen: { url: string; auth: string | null; redirect: string | undefined }[] = [];
  const doFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({
      url,
      auth: new Headers(init?.headers).get("authorization"),
      redirect: init?.redirect,
    });
    const path = url.replace("https://api.github.com", "");
    const hit = Object.entries(routes).find(([k]) => path.startsWith(k));
    return hit ? hit[1]() : new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { doFetch, seen };
}

const repos = [
  {
    name: "web",
    default_branch: "main",
    pushed_at: "2026-11-20T10:00:00Z",
    fork: false,
    archived: false,
  },
  {
    name: "old",
    default_branch: "main",
    pushed_at: "2020-01-01T00:00:00Z",
    fork: false,
    archived: true,
  },
  {
    name: "forked",
    default_branch: "main",
    pushed_at: "2026-11-20T10:00:00Z",
    fork: true,
    archived: false,
  },
  {
    name: "api",
    default_branch: "release/1",
    pushed_at: "2026-11-21T10:00:00Z",
    fork: false,
    archived: false,
  },
];
const env = { USAGE_GITHUB_TOKEN: "ghp_test_only" };

describe("usage discovery worker", () => {
  test("reads manifests of active repositories and stores findings under the lease", async () => {
    const { db, calls } = fakeDb([claim({ api: "2026-11-21T10:00:00Z" })]);
    const gh = fakeGitHub({
      "/orgs/acme/repos": () => json(repos),
      "/repos/acme/web/git/trees/main": () =>
        json({
          tree: [
            { path: "package.json", type: "blob" },
            { path: "node_modules/x/package.json", type: "blob" },
            { path: "Dockerfile", type: "blob" },
            { path: "src", type: "tree" },
          ],
        }),
      "/repos/acme/web/contents/package.json": () =>
        new Response(JSON.stringify({ dependencies: { react: "^19.0.0" } })),
      "/repos/acme/web/contents/Dockerfile": () => new Response("FROM node:22-alpine\n"),
    });
    const r = await runUsageDiscovery({ db, doFetch: gh.doFetch, env });
    expect(r.orgs).toEqual([
      { org: "acme", status: "complete", scanned: 1, unchanged: 1, errors: 0 },
    ]);
    const store = calls.find((c) => c.name === "usage_scan_store_repo")!;
    expect(store.args["_lease"]).toBe(claim().lease);
    expect(store.args["_repo"]).toEqual({
      name: "web",
      pushed_at: "2026-11-20T10:00:00Z",
      manifests: 2,
      truncated: false,
    });
    // Shallowest manifests first, then alphabetical (Dockerfile before package.json).
    expect(store.args["_findings"]).toEqual([
      { ecosystem: "docker", package: "node", version: "22-alpine", manifest: "Dockerfile" },
      { ecosystem: "npm", package: "react", version: "^19.0.0", manifest: "package.json" },
    ]);
    const finish = calls.find((c) => c.name === "usage_scan_finish")!;
    expect(finish.args).toMatchObject({ _status: "complete", _error: null, _seen: ["web", "api"] });
    // Only api.github.com, always with the token, never following redirects.
    expect(gh.seen.every((s) => s.url.startsWith("https://api.github.com/"))).toBe(true);
    expect(gh.seen.every((s) => s.auth === "Bearer ghp_test_only" && s.redirect === "manual")).toBe(
      true,
    );
    expect(gh.seen.some((s) => s.url.includes("/repos/acme/api/"))).toBe(false);
  });

  test("a missing env secret fails the organization without calling GitHub", async () => {
    const { db, calls } = fakeDb([claim()]);
    const gh = fakeGitHub({});
    const r = await runUsageDiscovery({ db, doFetch: gh.doFetch, env: {} });
    expect(r.orgs[0]).toMatchObject({ status: "failed", error: "missing_secret" });
    expect(gh.seen).toHaveLength(0);
    expect(calls.find((c) => c.name === "usage_scan_finish")?.args).toMatchObject({
      _status: "failed",
      _seen: [],
    });
  });

  test("a secret name outside the allowed pattern is never read", async () => {
    const { db } = fakeDb([{ ...claim(), token_secret: "GITHUB_TOKEN" }]);
    const gh = fakeGitHub({});
    const r = await runUsageDiscovery({ db, doFetch: gh.doFetch, env: { GITHUB_TOKEN: "x" } });
    expect(r.orgs[0]).toMatchObject({ status: "failed", error: "missing_secret" });
    expect(gh.seen).toHaveLength(0);
  });

  test("redirects and HTTP errors on the listing fail the run; nothing is stored", async () => {
    for (const status of [301, 401]) {
      const { db, calls } = fakeDb([claim()]);
      const gh = fakeGitHub({
        "/orgs/acme/repos": () =>
          new Response(null, { status, headers: { location: "https://evil.invalid/" } }),
      });
      const r = await runUsageDiscovery({ db, doFetch: gh.doFetch, env });
      expect(r.orgs[0]).toMatchObject({ status: "failed", error: `http_${status}` });
      expect(gh.seen).toHaveLength(1);
      expect(calls.some((c) => c.name === "usage_scan_store_repo")).toBe(false);
    }
  });

  test("a lost lease stops writing immediately and skips finish", async () => {
    const { db, calls } = fakeDb([claim()], { storeError: "lease_lost" });
    const gh = fakeGitHub({
      "/orgs/acme/repos": () => json(repos),
      "/repos/acme/": () => json({ tree: [] }),
    });
    const r = await runUsageDiscovery({ db, doFetch: gh.doFetch, env });
    expect(r.orgs[0]).toMatchObject({ status: "lease_lost" });
    expect(calls.filter((c) => c.name === "usage_scan_store_repo")).toHaveLength(1);
    expect(calls.some((c) => c.name === "usage_scan_finish")).toBe(false);
  });

  test("an unreadable repository makes the run partial so it is retried", async () => {
    const { db, calls } = fakeDb([claim()]);
    const gh = fakeGitHub({
      "/orgs/acme/repos": () => json(repos),
      "/repos/acme/web/git/trees": () => new Response("boom", { status: 500 }),
      "/repos/acme/api/git/trees/release%2F1": () => new Response("", { status: 409 }),
    });
    const r = await runUsageDiscovery({ db, doFetch: gh.doFetch, env });
    expect(r.orgs[0]).toMatchObject({ status: "partial", error: "repo_errors:1", scanned: 1 });
    expect(calls.find((c) => c.name === "usage_scan_finish")?.args).toMatchObject({
      _status: "partial",
      _error: "repo_errors:1",
    });
  });

  test("the run deadline ends the organization as partial", async () => {
    const { db, calls } = fakeDb([claim()]);
    const doFetch = ((_u: string, init?: RequestInit) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      )) as unknown as typeof fetch;
    const r = await runUsageDiscovery({ db, doFetch, env, budgetMs: 30 });
    expect(r.orgs[0]?.status).toBe("failed");
    expect(calls.find((c) => c.name === "usage_scan_finish")?.args).toMatchObject({
      _status: "failed",
      _error: "deadline",
    });
  });

  test("nothing to claim means no GitHub calls", async () => {
    const { db } = fakeDb([]);
    const gh = fakeGitHub({});
    expect(await runUsageDiscovery({ db, doFetch: gh.doFetch, env })).toEqual({ orgs: [] });
    expect(gh.seen).toHaveLength(0);
  });
});

const tech = (id: string, ring: UsageTechnology["ring"], repo_count: number): UsageTechnology => ({
  item_id: id,
  name: id,
  ring,
  quadrant: "tools",
  repo_count,
  uses: [],
});
const report = (over: Partial<UsageReport> = {}): UsageReport => ({
  technologies: [
    tech("jquery", "hold", 3),
    tech("struts", "hold", 0),
    tech("kafka", "adopt", 0),
    tech("react", "adopt", 4),
  ],
  missing: [{ ecosystem: "npm", package: "lodash", repo_count: 2, sample: ["acme/web"] }],
  missing_total: 1,
  aliases: [],
  orgs: [],
  is_admin: false,
  ...over,
});

describe("usage drift and helpers", () => {
  test("Hold in use, Adopt unused (only after a complete scan) and missing", () => {
    const before = usageDrift(report());
    expect(before.holdInUse.map((t) => t.item_id)).toEqual(["jquery"]);
    expect(before.adoptUnused).toEqual([]);
    expect(before.missing.map((m) => m.package)).toEqual(["lodash"]);
    const after = usageDrift(
      report({
        orgs: [
          {
            id: "o",
            org: "acme",
            token_secret: null,
            enabled: true,
            last_scan_at: "2026-11-25T00:00:00Z",
            last_status: "complete",
            last_error: null,
            scan_requested: false,
            scanning: false,
            repo_count: 2,
          },
        ],
      }),
    );
    expect(after.adoptUnused.map((t) => t.item_id)).toEqual(["kafka"]);
  });
  test("repositories per technology group packages", () => {
    const t = {
      ...tech("spring", "trial", 2),
      uses: [
        { repo: "acme/b", ecosystem: "maven" as const, package: "x:b" },
        { repo: "acme/a", ecosystem: "maven" as const, package: "x:z" },
        { repo: "acme/a", ecosystem: "maven" as const, package: "x:a" },
      ],
    };
    expect(reposFor(t)).toEqual([
      { repo: "acme/a", packages: ["x:a", "x:z"] },
      { repo: "acme/b", packages: ["x:b"] },
    ]);
  });
  test("pre-filled request names and alias input", () => {
    expect(suggestedName({ ecosystem: "maven", package: "org.postgresql:postgresql" })).toBe(
      "postgresql",
    );
    expect(suggestedName({ ecosystem: "npm", package: "@nestjs/core" })).toBe("core");
    expect(suggestedName({ ecosystem: "docker", package: "mcr.microsoft.com/dotnet/aspnet" })).toBe(
      "aspnet",
    );
    expect(requestSearch({ ecosystem: "pypi", package: "fastapi" })).toEqual({
      item: "",
      tab: "new",
      name: "fastapi",
    });
    expect(normalizeAlias("  Org.SpringFramework.Boot:* ")).toBe("org.springframework.boot:*");
    expect(normalizeAlias("bad alias")).toBeNull();
    expect(isValidTokenSecret("USAGE_GITHUB_TOKEN_ACME")).toBe(true);
    expect(isValidTokenSecret("GITHUB_TOKEN")).toBe(false);
  });
});
