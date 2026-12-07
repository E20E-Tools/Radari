// Tech Radar self-hosted: unit tests for the parts of the self-host layer that need no database.
// The database paths are covered by selfhost/tests/smoke.mjs against a running installation.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

process.env["APP_SECRET"] ??= "unit-test-secret-0123456789abcdefghijklmnop";

// @ts-expect-error plain JavaScript module without types
const lib = await import("../../selfhost/scripts/lib.mjs");
// @ts-expect-error plain JavaScript module without types
const jobs = await import("../../selfhost/scripts/jobs.mjs");
// @ts-expect-error plain JavaScript module without types
const migrate = await import("../../selfhost/scripts/migrate.mjs");
const tokens = await import("./server/tokens");
const compile = await import("./server/compile");
const http = await import("./server/http");

describe("setup code", () => {
  test("the wizard's script and the server derive the same code", () => {
    expect(lib.setupCode(process.env["APP_SECRET"])).toBe(tokens.setupCode());
    expect(tokens.setupCode()).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  });
  test("derived environment never leaves the cron secret empty", () => {
    const env = lib.derivedEnv({ APP_SECRET: process.env["APP_SECRET"] });
    expect(env.CRON_SECRET.length).toBeGreaterThan(20);
    expect(env.SUPABASE_SERVICE_ROLE_KEY).not.toBe(env.SUPABASE_PUBLISHABLE_KEY);
    expect(() => lib.derivedEnv({ APP_SECRET: "short" })).toThrow();
  });
  test("deployment identity: release + commit, platform, values already set are kept", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    expect(lib.deploymentEnv({ SELFHOST_VERSION: "0.1.8", GIT_COMMIT_SHA: sha })).toEqual({
      RADAR_DEPLOYMENT_ID: "selfhost-0.1.8-0123456789ab",
      RADAR_ENV: "self-hosted (compose)",
    });
    expect(lib.deploymentEnv({ SELFHOST_VERSION: "0.1.8", RADAR_PLATFORM: "kubernetes" })).toEqual({
      RADAR_ENV: "self-hosted (kubernetes)",
    });
    expect(
      lib.deploymentEnv({
        SELFHOST_VERSION: "0.1.8",
        GIT_COMMIT_SHA: sha,
        RADAR_DEPLOYMENT_ID: "mine",
        RADAR_ENV: "prod",
      }),
    ).toEqual({});
  });
});

describe("job schedules", () => {
  const at = (iso: string) => new Date(iso);
  test("every schedule parses", () => {
    for (const job of jobs.JOBS)
      expect(() => jobs.cronMatches(job.schedule, new Date())).not.toThrow();
  });
  test("steps, lists and fixed values", () => {
    expect(jobs.cronMatches("*/5 * * * *", at("2026-12-03T10:15:00Z"))).toBe(true);
    expect(jobs.cronMatches("*/5 * * * *", at("2026-12-03T10:16:00Z"))).toBe(false);
    expect(jobs.cronMatches("0 6 * * 1", at("2026-11-30T06:00:00Z"))).toBe(true); // a Monday
    expect(jobs.cronMatches("0 6 * * 1", at("2026-12-01T06:00:00Z"))).toBe(false);
    expect(jobs.cronMatches("7 6 1 1,4,7,10 *", at("2027-04-01T06:07:00Z"))).toBe(true);
    expect(jobs.cronMatches("7 6 1 1,4,7,10 *", at("2027-05-01T06:07:00Z"))).toBe(false);
  });
  test("every scheduled job has its route, including the monthly architecture snapshot", () => {
    for (const job of jobs.JOBS)
      expect(existsSync(`src/routes/api/public/jobs/${job.name}.ts`)).toBe(true);
    expect(jobs.JOBS).toContainEqual({ name: "architecture-snapshot", schedule: "13 3 1 * *" });
  });
  test("the superseded request e-mail job and the data cleanup are not scheduled", () => {
    const names = jobs.JOBS.map((j: { name: string }) => j.name);
    expect(names).not.toContain("request-update-email");
    expect(names).not.toContain("data-cleanup");
  });
});

describe("fresh-install statements from migrations", () => {
  const sql = `-- comment with INSERT INTO public.feature_flags
INSERT INTO public.feature_flags (key, enabled) VALUES ('a', true) ON CONFLICT DO NOTHING;
CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN INSERT INTO public.feature_flags VALUES ('x'); END $$;
UPDATE public.committee_settings SET x = 'semi;colon' WHERE id = 1;
INSERT INTO public.other_table VALUES (1);
DROP POLICY IF EXISTS "p" ON storage.objects;
CREATE POLICY "p" ON storage.objects FOR SELECT USING (bucket_id = 'b');
CREATE POLICY "q" ON public.t FOR SELECT USING (true);`;
  test("seed statements: only the listed tables, never inside function bodies", () => {
    const got = migrate.seedStatements(sql, ["feature_flags", "committee_settings"]);
    expect(got).toHaveLength(2);
    expect(got[0]).toContain("VALUES ('a', true)");
    expect(got[1]).toContain("'semi;colon'");
  });
  test("storage policy statements", () => {
    const got = migrate.storagePolicyStatements(sql);
    expect(got).toHaveLength(2);
    expect(got.every((s: string) => s.includes("storage.objects"))).toBe(true);
  });
});

describe("query compiler helpers", () => {
  test("select strings with embeds and casts", () => {
    const nodes = compile.parseSelect("id,data,owner:profiles!owner_id(name),total::text");
    expect(nodes.map((n) => n.type)).toEqual(["col", "col", "embed", "col"]);
  });
  test("identifiers are quoted", () => {
    expect(compile.q('we"ird')).toBe('"we""ird"');
  });
  test("top-level split keeps nested parentheses", () => {
    expect(compile.splitTop("a,b(c,d),e")).toEqual(["a", "b(c,d)", "e"]);
  });
  test("update with returned rows returns only the table's columns", () => {
    const col = (name: string, type: string) => ({
      name,
      type,
      isArray: false,
      isJson: false,
      generated: false,
    });
    const cat = {
      relations: new Map([
        [
          "public.runs",
          {
            schema: "public",
            name: "runs",
            kind: "r",
            columns: new Map([
              ["id", col("id", "uuid")],
              ["status", col("status", "text")],
            ]),
            pk: ["id"],
          },
        ],
      ]),
      fks: [],
      fns: new Map(),
      loadedAt: 0,
    };
    const out = compile.compile(
      {
        kind: "update",
        schema: "public",
        table: "runs",
        values: { status: "running" },
        filters: [{ col: "id", op: "eq", value: "x" }],
        order: [],
        select: "id",
      } as never,
      cat as never,
    );
    // RETURNING * would also return the json record's "id": "column reference id is ambiguous".
    expect(out.text).not.toContain("RETURNING *");
    expect(out.text).toMatch(/RETURNING t\w*\.\*/);
  });
});

describe("shared gateway (several apps on one server)", () => {
  test("site lines carry each app's probe path; EA-Hub's is the default", async () => {
    const gw = await import("../../deploy/gateway/router.mjs");
    const s = gw.parseSites(
      "# generated\ntech-radar--main radar-main-caddy /_selfhost/tls/allowed\nea-hub--main site-main\nBAD x\nx--y up no-leading-slash\n",
    );
    expect(s.get("tech-radar--main")).toEqual({
      upstream: "radar-main-caddy",
      probe: "/_selfhost/tls/allowed",
    });
    expect(s.get("ea-hub--main")).toEqual({ upstream: "site-main", probe: gw.DEFAULT_PROBE });
    expect(s.size).toBe(2);
    expect(gw.GATEWAY_VERSION).toBeGreaterThanOrEqual(2);
  });

  test("each site is asked on its own probe path; one owner per name", async () => {
    const gw = await import("../../deploy/gateway/router.mjs");
    const asked: string[] = [];
    const sites = new Map([
      ["tech-radar--main", { upstream: "radar-main-caddy", probe: "/_selfhost/tls/allowed" }],
      ["ea-hub--main", { upstream: "site-main", probe: "/api/selfhost/tls/allowed" }],
    ]);
    const owner: Record<string, string> = {
      "radar.1-2-3-4.sslip.io": "radar-main-caddy",
      "1-2-3-4.sslip.io": "site-main",
    };
    const r = gw.createResolver({
      sites: () => sites,
      log: () => {},
      ask: async (t: { upstream: string; probe: string }, name: string) => {
        asked.push(`${t.upstream}${t.probe}`);
        return owner[name] === t.upstream ? "yes" : "no";
      },
    });
    expect(await r.resolve("radar.1-2-3-4.sslip.io")).toBe("tech-radar--main");
    expect(await r.resolve("1-2-3-4.sslip.io")).toBe("ea-hub--main");
    expect(await r.resolve("other.example")).toBeNull();
    expect(asked).toContain("radar-main-caddy/_selfhost/tls/allowed");
    expect(asked).toContain("site-main/api/selfhost/tls/allowed");
  });

  // The installer scripts run on Linux and macOS servers (POSIX sh), not on Windows.
  test.skipIf(process.platform === "win32")(
    "an address on the server's bare IP gets the app's own name when it joins",
    () => {
      const out = (url: string, prefix: string) =>
        execFileSync(
          "sh",
          [
            "-c",
            `. deploy/gateway/selfhost-gateway.sh && sg_join_address "$1" "$2"`,
            "sh",
            url,
            prefix,
          ],
          { encoding: "utf8" },
        ).trim();
      expect(out("https://165-232-142-142.sslip.io", "radar")).toBe(
        "https://radar.165-232-142-142.sslip.io",
      );
      expect(out("https://radar.example.com", "radar")).toBe("https://radar.example.com");
      expect(out("http://localhost", "radar")).toBe("http://localhost");
    },
  );
});

describe("same-site check behind a CDN", () => {
  const post = (url: string, origin: string) =>
    new Request(url, { method: "POST", headers: { origin } });
  test("the site address is accepted when the CDN forwards the load balancer's Host", () => {
    const before = process.env["SITE_URL"];
    process.env["SITE_URL"] = "https://d123.cloudfront.net";
    try {
      const lb = "http://tech-radar-alb-1.eu-north-1.elb.amazonaws.com/_selfhost/v1/query";
      expect(http.sameSite(post(lb, "https://d123.cloudfront.net"))).toBe(true);
      expect(http.sameSite(post(lb, "https://evil.example"))).toBe(false);
      expect(http.sameSite(post("http://localhost/x", "http://localhost"))).toBe(true);
    } finally {
      if (before === undefined) delete process.env["SITE_URL"];
      else process.env["SITE_URL"] = before;
    }
  });
});

describe("visitor address", () => {
  test("client-sent address headers are replaced by the real peer", () => {
    delete process.env["TRUST_PROXY_HOPS"];
    const req = new Request("http://localhost/x", {
      headers: {
        "x-selfhost-peer": "203.0.113.9",
        "cf-connecting-ip": "203.0.113.9",
        "x-forwarded-for": "198.51.100.1",
      },
    });
    Object.defineProperty(req, "ip", { value: "::ffff:127.0.0.1" });
    const out = http.normalizeRequest(req);
    expect(http.clientIp(out)).toBe("127.0.0.1");
    expect(out.headers.get("cf-connecting-ip")).toBe("127.0.0.1");
  });
  test("behind one trusted proxy the right-most forwarded address counts", () => {
    process.env["TRUST_PROXY_HOPS"] = "1";
    const req = new Request("http://localhost/x", {
      headers: { "x-forwarded-for": "198.51.100.1, 192.0.2.44" },
    });
    expect(http.clientIp(http.normalizeRequest(req))).toBe("192.0.2.44");
    delete process.env["TRUST_PROXY_HOPS"];
  });
});

describe("upstream changes adopted early", () => {
  const { adopted } = JSON.parse(readFileSync("selfhost/db/adopted.json", "utf8"));
  test("each adopted change names an existing selfhost migration", () => {
    for (const own of Object.values(adopted) as string[])
      expect(existsSync(`selfhost/db/migrations/${own.replace(/^selfhost\//, "")}`)).toBe(true);
  });
  test("an upstream migration is matched by its file name ending", () => {
    const { adoptedBy } = migrate;
    expect(adoptedBy("0167_architecture_snapshots.sql", adopted)).toBe(
      "selfhost/2026-12-03-architecture-snapshots.sql",
    );
    expect(adoptedBy("0170_architecture_snapshots.sql", adopted)).toBe(
      "selfhost/2026-12-03-architecture-snapshots.sql",
    );
    expect(adoptedBy("0169_other_change.sql", adopted)).toBeNull();
  });
  test("adopted migrations can run again (also after upstream created the same objects)", () => {
    for (const own of Object.values(adopted) as string[]) {
      const body = readFileSync(
        `selfhost/db/migrations/${own.replace(/^selfhost\//, "")}`,
        "utf8",
      ).replace(/--[^\n]*/g, "");
      expect(body).not.toMatch(/CREATE (TABLE|UNIQUE INDEX|INDEX) (?!IF NOT EXISTS)/);
      expect(body).not.toMatch(/CREATE (FUNCTION|TRIGGER)/);
    }
    const snapshots = readFileSync(
      "selfhost/db/migrations/2026-12-03-architecture-snapshots.sql",
      "utf8",
    );
    expect(snapshots).toMatch(/DROP POLICY IF EXISTS "Admins read architecture snapshots"/);
  });
  test("the drift notice copy matches upstream's SQL (staged or released)", () => {
    const released = readdirSync("drizzle/migrations").find((f) =>
      f.endsWith("_architecture_drift_notice.sql"),
    );
    const upstream = readFileSync(
      released
        ? `drizzle/migrations/${released}`
        : "supabase/pending/0168_architecture_drift_notice.sql",
      "utf8",
    );
    const ours = readFileSync(
      "selfhost/db/migrations/2026-12-03-architecture-drift-notice.sql",
      "utf8",
    );
    const code = (sql: string) =>
      sql
        .replace(/--[^\n]*\n/g, "")
        .replace("CREATE OR REPLACE FUNCTION", "CREATE FUNCTION")
        .trim();
    expect(code(ours)).toBe(code(upstream));
    expect(migrate.adoptedBy("0168_architecture_drift_notice.sql", adopted)).toBe(
      "selfhost/2026-12-03-architecture-drift-notice.sql",
    );
  });
});

describe("backup encryption (off-server copies)", () => {
  test("round trip, and a wrong key or a cut file is refused", async () => {
    const crypt = await import("../../selfhost/scripts/backup-crypt.mjs");
    const { mkdtempSync, writeFileSync, truncateSync, statSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "radar-crypt-"));
    const plain = Buffer.alloc(2_500_000, 7); // more than two 1 MiB chunks
    plain.write("tech radar backup", 1_048_570);
    writeFileSync(join(dir, "a.tar"), plain);
    const k = crypt.keygen();
    expect(k.publicKey.startsWith("tech-radar-backup-pub:")).toBe(true);
    await crypt.encryptTo(join(dir, "a.tar"), join(dir, "a.tar.enc"), k.publicKey);
    await crypt.decryptFile(join(dir, "a.tar.enc"), join(dir, "b.tar"), k.privateKey);
    expect(readFileSync(join(dir, "b.tar")).equals(plain)).toBe(true);
    const other = crypt.keygen();
    await expect(
      crypt.decryptFile(join(dir, "a.tar.enc"), join(dir, "c.tar"), other.privateKey),
    ).rejects.toThrow();
    truncateSync(join(dir, "a.tar.enc"), statSync(join(dir, "a.tar.enc")).size - 1_048_600);
    await expect(
      crypt.decryptFile(join(dir, "a.tar.enc"), join(dir, "d.tar"), k.privateKey),
    ).rejects.toThrow();
  });
});

describe("metrics", () => {
  test("404 without METRICS_TOKEN, 401 with a wrong token", async () => {
    const metrics = await import("./server/metrics");
    delete process.env["METRICS_TOKEN"];
    const req = (auth?: string) =>
      new Request("http://x/metrics", auth ? { headers: { authorization: auth } } : {});
    expect((await metrics.metricsResponse(req())).status).toBe(404);
    process.env["METRICS_TOKEN"] = "metrics-token-0123456789";
    expect((await metrics.metricsResponse(req("Bearer nope"))).status).toBe(401);
    expect(
      metrics.tokenMatches("Bearer metrics-token-0123456789", "metrics-token-0123456789"),
    ).toBe(true);
    delete process.env["METRICS_TOKEN"];
  });
});

describe("cloud templates (deploy/cloud)", () => {
  const read = (p: string) =>
    readFileSync(new URL(`../../deploy/cloud/${p}`, import.meta.url), "utf8");
  test("Cloud Scheduler runs exactly the jobs of jobs.mjs, at the same times", () => {
    const tf = read("gcp/main.tf");
    const block = tf.slice(tf.indexOf("jobs = {"), tf.indexOf("}", tf.indexOf("jobs = {")));
    const listed = [...block.matchAll(/"([a-z-]+)"\s*=\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]);
    expect(listed).toEqual(
      jobs.JOBS.map((j: { name: string; schedule: string }) => [j.name, j.schedule]),
    );
  });
  test("the setup-code one-liners derive the same code as the site", () => {
    const secret = "cloud-template-secret-0123456789abcdefghij";
    const scripts = [
      read("aws/tech-radar.cfn.yaml").match(/node -e '([^']+)'/)?.[1],
      read("gcp/main.tf")
        .match(/node -e '([^']+)'/)?.[1]
        ?.replaceAll('\\"', '"'),
    ];
    for (const script of scripts) {
      expect(script).toBeTruthy();
      const r = Bun.spawnSync(["node", "-e", script!], { stdin: Buffer.from(`${secret}\n`) });
      expect(r.stdout.toString().trim()).toBe(lib.setupCode(secret));
    }
  });
  test("database URLs from parts: encoded passwords, URLs already set are kept", () => {
    const env = lib.databaseEnv({
      DB_HOST: "db.example.internal",
      DB_APP_PASSWORD: "app pass/1",
      DB_OWNER_USER: "postgres",
      DB_OWNER_PASSWORD: "p@ss:w#rd",
    });
    expect(env.DATABASE_URL).toBe(
      "postgres://radar_app:app%20pass%2F1@db.example.internal:5432/radar",
    );
    expect(env.DATABASE_OWNER_URL).toBe(
      "postgres://postgres:p%40ss%3Aw%23rd@db.example.internal:5432/radar",
    );
    expect(new URL(env.DATABASE_OWNER_URL).password).toBe("p%40ss%3Aw%23rd");
    expect(
      lib.databaseEnv({ DB_HOST: "h", DB_APP_PASSWORD: "x", DATABASE_URL: "postgres://k" }),
    ).toEqual({});
    expect(lib.databaseEnv({ DATABASE_URL: "postgres://k" })).toEqual({});
  });
});
