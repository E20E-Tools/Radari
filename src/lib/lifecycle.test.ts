import { describe, expect, test } from "bun:test";
import {
  addMonths,
  advisoryText,
  checkSources,
  defaultVersion,
  licenceClass,
  matchProduct,
  parseOsvBatch,
  parseProduct,
  parseProductIndex,
  slugCandidates,
  supportState,
  versionLicence,
} from "./lifecycle";
import {
  cachedResolver,
  checkLifecycleUrl,
  fetchLifecycleJson,
  lookupLicence,
} from "./lifecycle-fetch";
import { runLifecycleRefresh } from "./lifecycle-job.server";

const publicDns = async () => ["93.184.216.34"];

describe("matching technologies to endoflife.date products", () => {
  const index = parseProductIndex({
    result: [
      { name: "nodejs", aliases: ["node"] },
      { name: "spring-boot", aliases: [] },
      { name: "postgresql", aliases: ["postgres"] },
      { name: "BAD NAME", aliases: [] },
    ],
  });
  test("names, dots and aliases match; the override always wins", () => {
    expect(slugCandidates("Node.js")).toContain("nodejs");
    expect(matchProduct("Node.js", null, index)).toBe("nodejs");
    expect(matchProduct("Spring Boot", null, index)).toBe("spring-boot");
    expect(matchProduct("Postgres", null, index)).toBe("postgresql");
    expect(matchProduct("Kafka", null, index)).toBeNull();
    expect(matchProduct("Kafka", "apache-kafka", index)).toBe("apache-kafka");
    expect(index?.names.has("BAD NAME")).toBe(false);
  });
  test("product reply keeps only well-formed fields", () => {
    const p = parseProduct({
      result: {
        name: "nodejs",
        label: "Node.js",
        releases: [
          {
            name: "22",
            label: "22 (LTS)",
            releaseDate: "2024-04-24",
            isLts: true,
            isEol: false,
            eolFrom: "2027-04-30",
            latest: { name: "22.12.0", date: "2026-11-01" },
          },
          { name: "21", isEol: true, eolFrom: "not a date" },
          { name: "" },
        ],
      },
    });
    expect(p?.product).toBe("nodejs");
    expect(p?.releases).toHaveLength(2);
    expect(p?.releases[0]).toMatchObject({ eolFrom: "2027-04-30", latest: "22.12.0", isLts: true });
    expect(p?.releases[1]?.eolFrom).toBeNull();
    expect(parseProduct({ nope: true })).toBeNull();
  });
});

describe("advisories and licences", () => {
  test("OSV batch: count, more pages and only safe ids", () => {
    const r = parseOsvBatch({
      results: [
        {
          vulns: [{ id: "GHSA-1234-5678-9abc" }, { id: "<script>" }, { id: "CVE-2025-1" }],
          next_page_token: "abc",
        },
      ],
    });
    expect(r).toEqual({ count: 2, more: true, ids: ["GHSA-1234-5678-9abc", "CVE-2025-1"] });
    expect(parseOsvBatch({ results: [{}] })).toEqual({ count: 0, more: false, ids: [] });
  });
  test("advisory wording never claims safety", () => {
    expect(advisoryText(0, false)).toContain("does not mean it is safe");
    expect(advisoryText(3, true)).toContain("3+ known advisories");
    for (const t of [advisoryText(0, false), advisoryText(1, false), advisoryText(null, false)])
      expect(t.toLowerCase()).not.toMatch(/(?<!does not mean it )is safe|secure/);
  });
  test("deps.dev default version and licence expression", () => {
    expect(
      defaultVersion({
        versions: [
          { versionKey: { version: "1.0.0" } },
          { versionKey: { version: "2.0.0" }, isDefault: true },
        ],
      }),
    ).toBe("2.0.0");
    expect(versionLicence({ licenses: ["MIT", "Apache-2.0"] })).toBe("MIT AND Apache-2.0");
    expect(versionLicence({ licenses: [] })).toBeNull();
  });
  test("licence classes: source-available terms are flagged, Boost is still open source", () => {
    expect(licenceClass("MIT")).toBe("open_source");
    expect(licenceClass("BUSL-1.1")).toBe("source_available");
    expect(licenceClass("SSPL-1.0")).toBe("source_available");
    expect(licenceClass("Elastic-2.0")).toBe("source_available");
    expect(licenceClass("BSL-1.0")).toBe("open_source");
    expect(licenceClass("non-standard")).toBe("unknown");
    expect(licenceClass(null)).toBe("unknown");
  });
});

describe("support state and editor input", () => {
  const r = (eolFrom: string | null, isEol = false) => ({
    name: "1",
    label: "1",
    releaseDate: null,
    isLts: false,
    isEol,
    eolFrom,
    latest: null,
    latestDate: null,
  });
  test("ended, ending within six months, supported, no date", () => {
    expect(supportState(r("2026-11-01"), "2026-11-26")).toBe("ended");
    expect(supportState(r("2027-05-01"), "2026-11-26")).toBe("ending_soon");
    expect(supportState(r("2027-06-01"), "2026-11-26")).toBe("supported");
    expect(supportState(r(null), "2026-11-26")).toBe("no_date");
    expect(supportState(r(null, true), "2026-11-26")).toBe("ended");
    expect(supportState(undefined, "2026-11-26")).toBe("unknown");
    expect(addMonths("2026-08-31", 6)).toBe("2027-02-28");
  });
  test("checkSources cleans and rejects bad values", () => {
    const ok = checkSources({
      eolProduct: " NodeJS ",
      eolCycle: "22",
      ecosystem: "npm",
      packageName: "node",
      releaseNotesUrl: "https://nodejs.org/en/blog/release",
    });
    expect(ok).toMatchObject({ ok: true, value: { eolProduct: "nodejs", ecosystem: "npm" } });
    const bad = (v: Record<string, string>) =>
      checkSources({
        eolProduct: null,
        eolCycle: null,
        ecosystem: null,
        packageName: null,
        releaseNotesUrl: null,
        ...v,
      }).ok;
    expect(bad({ releaseNotesUrl: "http://example.com" })).toBe(false);
    expect(bad({ releaseNotesUrl: "https://user@example.com/x" })).toBe(false);
    expect(bad({ ecosystem: "npm" })).toBe(false);
    expect(bad({ ecosystem: "cocoapods", packageName: "x" })).toBe(false);
    expect(bad({ eolProduct: "has space" })).toBe(false);
  });
});

describe("guarded fetch", () => {
  test("only the three allow-listed https hosts", () => {
    expect(checkLifecycleUrl("https://endoflife.date/api/v1/products")).not.toBeNull();
    expect(checkLifecycleUrl("https://api.osv.dev/v1/querybatch")).not.toBeNull();
    expect(checkLifecycleUrl("https://api.deps.dev/v3/systems/npm/packages/x")).not.toBeNull();
    expect(checkLifecycleUrl("http://endoflife.date/x")).toBeNull();
    expect(checkLifecycleUrl("https://evil.example/x")).toBeNull();
    expect(checkLifecycleUrl("https://endoflife.date:8443/x")).toBeNull();
    expect(checkLifecycleUrl("https://u:p@endoflife.date/x")).toBeNull();
  });
  test("refuses redirects, private addresses and large bodies; never sends credentials", async () => {
    let init: RequestInit | undefined;
    const redirect = await fetchLifecycleJson(
      "https://endoflife.date/api/v1/products",
      {},
      {
        resolve: publicDns,
        doFetch: (async (_u: string, i: RequestInit) => {
          init = i;
          return new Response("", { status: 302, headers: { location: "https://x.test" } });
        }) as never,
      },
    );
    expect(redirect).toEqual({ ok: false, error: "redirect" });
    expect(init?.redirect).toBe("manual");
    expect(init?.credentials).toBe("omit");
    const priv = await fetchLifecycleJson(
      "https://endoflife.date/api/v1/products",
      {},
      { resolve: async () => ["10.0.0.1"], doFetch: (async () => Response.json({})) as never },
    );
    expect(priv).toEqual({ ok: false, error: "not_public" });
    const big = await fetchLifecycleJson(
      "https://api.osv.dev/v1/querybatch",
      { method: "POST", body: "{}" },
      { resolve: publicDns, doFetch: (async () => new Response("x".repeat(3_000_001))) as never },
    );
    expect(big).toEqual({ ok: false, error: "too_large" });
    const blocked = await fetchLifecycleJson("https://evil.example/", {});
    expect(blocked).toEqual({ ok: false, error: "not_allowed" });
  });
  test("deadline covers a server that never answers", async () => {
    const r = await fetchLifecycleJson(
      "https://endoflife.date/api/v1/products",
      {},
      { resolve: publicDns, doFetch: (() => new Promise(() => {})) as never, timeoutMs: 20 },
    );
    expect(r).toEqual({ ok: false, error: "timeout" });
  });
  test("licence lookup reads the default version; DNS answers are reused within a run", async () => {
    let lookups = 0;
    const resolve = cachedResolver(async () => {
      lookups++;
      return ["93.184.216.34"];
    });
    const urls: string[] = [];
    const doFetch = (async (u: string) => {
      urls.push(u);
      return u.endsWith("/versions/2.0.0")
        ? Response.json({ licenses: ["SSPL-1.0"] })
        : Response.json({ versions: [{ versionKey: { version: "2.0.0" }, isDefault: true }] });
    }) as never;
    expect(await lookupLicence("npm", "@scope/pkg", { resolve, doFetch })).toEqual({
      value: "SSPL-1.0",
      version: "2.0.0",
    });
    expect(urls[0]).toBe("https://api.deps.dev/v3/systems/npm/packages/%40scope%2Fpkg");
    expect(lookups).toBe(1);
  });
});

describe("scheduled refresh", () => {
  type Call = { fn: string; args: Record<string, unknown> };
  const fakeDb = (claim: unknown, record: (a: Record<string, unknown>) => unknown) => {
    const calls: Call[] = [];
    return {
      calls,
      db: {
        rpc: async (fn: string, args: Record<string, unknown>) => {
          calls.push({ fn, args });
          if (fn === "lifecycle_claim") return { data: claim, error: null };
          if (fn === "lifecycle_record") return { data: record(args), error: null };
          return { data: { ok: true }, error: null };
        },
      } as never,
    };
  };
  const doFetch = (async (u: string) => {
    if (u.endsWith("/api/v1/products")) return Response.json({ result: [{ name: "nodejs" }] });
    if (u.includes("/api/v1/products/nodejs"))
      return Response.json({ result: { name: "nodejs", label: "Node.js", releases: [] } });
    if (u.includes("api.osv.dev"))
      return Response.json({ results: [{ vulns: [{ id: "GHSA-1" }] }] });
    if (u.endsWith("/versions/1.0.0")) return Response.json({ licenses: ["MIT"] });
    if (u.includes("api.deps.dev"))
      return Response.json({ versions: [{ versionKey: { version: "1.0.0" }, isDefault: true }] });
    return new Response("", { status: 404 });
  }) as never;

  test("disabled or busy claim does nothing", async () => {
    const { db, calls } = fakeDb({ ok: false, code: "feature_disabled" }, () => ({}));
    expect(await runLifecycleRefresh(db, { resolve: publicDns, doFetch })).toEqual({
      skipped: "feature_disabled",
    });
    expect(calls.map((c) => c.fn)).toEqual(["lifecycle_claim"]);
  });

  test("checks each technology, records facts with the lease token, then finishes", async () => {
    const { db, calls } = fakeDb(
      {
        ok: true,
        token: "tok",
        items: [
          { id: "n", name: "Node.js", eolProduct: null, ecosystem: "npm", package: "node" },
          { id: "k", name: "Kafka", eolProduct: null, ecosystem: null, package: null },
        ],
      },
      (a) => ({ ok: true, licenceChanged: a["_item"] === "n" }),
    );
    const r = await runLifecycleRefresh(db, { resolve: publicDns, doFetch });
    expect(r).toMatchObject({ checked: 2, licenceChanges: 1, errors: 0 });
    const recs = calls.filter((c) => c.fn === "lifecycle_record");
    expect(recs.every((c) => c.args["_token"] === "tok")).toBe(true);
    expect(recs[0]?.args["_facts"]).toMatchObject({
      eol: { product: "nodejs" },
      advisories: { count: 1, ids: ["GHSA-1"] },
      licence: { value: "MIT", version: "1.0.0" },
    });
    expect(recs[1]?.args["_facts"]).toEqual({ eol: { error: "not_found" } });
    expect(calls.at(-1)?.fn).toBe("lifecycle_finish");
  });

  test("a lost lease stops the run without finishing; the time budget stops new checks", async () => {
    const lost = fakeDb(
      {
        ok: true,
        token: "tok",
        items: [{ id: "n", name: "Node.js", eolProduct: "nodejs", ecosystem: null, package: null }],
      },
      () => ({ ok: false, code: "lease_lost" }),
    );
    expect(await runLifecycleRefresh(lost.db, { resolve: publicDns, doFetch })).toEqual({
      checked: 0,
      stopped: "lease_lost",
    });
    expect(lost.calls.some((c) => c.fn === "lifecycle_finish")).toBe(false);
    let t = 0;
    const slow = fakeDb(
      {
        ok: true,
        token: "tok",
        items: [
          { id: "a", name: "A", eolProduct: "nodejs", ecosystem: null, package: null },
          { id: "b", name: "B", eolProduct: "nodejs", ecosystem: null, package: null },
        ],
      },
      () => ({ ok: true }),
    );
    const r = await runLifecycleRefresh(slow.db, {
      resolve: publicDns,
      doFetch,
      now: () => (t += 30_000),
    });
    expect(r).toMatchObject({ checked: 1, stopped: "time_budget" });
  });
});
