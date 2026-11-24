// Dependency scan: graph/exposure, detection on synthetic vulnerable fixtures (never installed),
// unknown preservation, incomplete scans, gates, bounded reports and the real project lockfile.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildInventory,
  buildReport,
  crossCheckOsv,
  parseOsvJson,
  evaluateGate,
  metadataFromRegistry,
  parseAuditJson,
  parseBunLock,
  patchedFrom,
  renderMarkdown,
  toIngestSummary,
} from "./deps/scan-lib";

const dir = fileURLToPath(new URL("./deps/fixtures/", import.meta.url));
const lock = parseBunLock(readFileSync(dir + "vulnerable.lock", "utf8"));
const inv = buildInventory(lock);
const audit = parseAuditJson(readFileSync(dir + "audit.json", "utf8"));
const sat = (v: string, r: string) => Bun.semver.satisfies(v, r);
const report = buildReport(inv, audit, sat, [], new Date("2026-11-04T00:00:00Z"));
const pkg = (key: string) => inv.packages.find((p) => p.key === key)!;

describe("inventory", () => {
  test("parses Bun v3 lockfile with trailing commas and nested keys", () => {
    expect(inv.lockfileVersion).toBe(3);
    expect(inv.packages.map((p) => p.key)).toContain("lint-tool/evil-parse");
  });
  test("exposure: shared counts as production, dev-only stays development", () => {
    expect(pkg("shared-util").exposure).toBe("production");
    expect(pkg("shared-util").developmentPath).toEqual(["lint-tool@2.0.0", "shared-util@1.0.0"]);
    expect(pkg("glob-match").exposure).toBe("development");
    expect(pkg("lint-tool/evil-parse").exposure).toBe("development");
    expect(pkg("evil-parse").productionPath).toEqual(["web-lib@1.2.0", "evil-parse@0.9.1"]);
  });
  test("direct kinds and URL tarball source", () => {
    expect(pkg("web-lib").direct).toBe("dependency");
    expect(pkg("lint-tool").direct).toBe("devDependency");
    expect(pkg("xlsx").source).toBe("url-tarball");
    expect(pkg("xlsx").version).toBe("0.20.2");
  });
  test("real project lockfile resolves every direct dependency", () => {
    const real = buildInventory(
      parseBunLock(readFileSync(new URL("../bun.lock", import.meta.url), "utf8")),
    );
    expect(real.lockfileVersion).toBe(3);
    expect(real.unresolved).toEqual([]);
    const mm = real.packages.filter((p) => p.name === "minimatch");
    expect(mm.length).toBeGreaterThan(0);
    expect(mm.every((p) => p.exposure === "development")).toBe(true);
    expect(real.packages.find((p) => p.name === "react")?.exposure).toBe("production");
  });
});

describe("advisories", () => {
  test("detects fixture advisories per installed copy", () => {
    const ids = report.findings.map((f) => `${f.key}:${f.advisoryId}:${f.exposure}`);
    expect(ids).toContain("evil-parse:GHSA-2222-3333-4444:production");
    expect(ids).toContain("lint-tool/evil-parse:GHSA-2222-3333-4444:development");
    expect(ids).toContain("glob-match:GHSA-5555-6666-7777:development");
    expect(report.counts.critical).toBe(2);
    expect(report.productionCounts.critical).toBe(1);
  });
  test("non-matching range is listed as unmatched, not dropped", () => {
    expect(report.unmatchedAdvisories.some((u) => u.advisoryId === "GHSA-8888-9999-cccc")).toBe(
      true,
    );
  });
  test("unknown range/severity is preserved and unsafe links dropped", () => {
    const f = report.findings.find((x) => x.advisoryId === "NPM-1000004")!;
    expect(f.severity).toBe("unknown");
    expect(f.patched).toBeNull();
    expect(f.url).toBeNull();
    expect(f.cves).toEqual([]);
  });
  test("patched version derivation", () => {
    expect(patchedFrom("<11.0.1")).toBe("11.0.1");
    expect(patchedFrom(">=3.0.0 <3.0.5")).toBe("3.0.5");
    expect(patchedFrom("<1.0.0 || >=2.0.0 <2.1.0")).toBeNull();
    expect(patchedFrom(null)).toBeNull();
  });
  test("URL tarball gets an explicit coverage caveat", () => {
    expect(report.coverageCaveats.join(" ")).toContain("xlsx@0.20.2");
  });
});

describe("incomplete scans are never clean", () => {
  for (const [label, text] of [
    ["empty", ""],
    ["html error", "<html>404</html>"],
    ["array", "[]"],
  ] as const) {
    test(label, () => {
      const r = buildReport(inv, parseAuditJson(text), sat);
      expect(r.scanStatus).toBe("incomplete");
      expect(evaluateGate(r, "g", "all", "critical").passed).toBe(false);
      expect(renderMarkdown(r, [], null)).toContain("not** a clean result");
    });
  }
  test("unsupported lockfile version", () => {
    const r = buildReport({ ...inv, lockfileVersion: 1 }, audit, sat);
    expect(r.incompleteReasons).toContain("unsupported_lockfile_version_1");
  });
  test("audit process failure reason", () => {
    expect(buildReport(inv, parseAuditJson("{}"), sat, ["audit_timeout"]).scanStatus).toBe(
      "incomplete",
    );
  });
});

describe("gates", () => {
  test("all-dependency high gate fails on dev-only high", () => {
    const devOnly = {
      ...report,
      findings: report.findings.filter(
        (f) => f.exposure === "development" && f.severity === "high",
      ),
    };
    expect(evaluateGate(devOnly, "all", "all", "high").passed).toBe(false);
    expect(evaluateGate(devOnly, "prod", "production", "high").passed).toBe(true);
  });
  test("production gate fails on production critical; off passes", () => {
    expect(evaluateGate(report, "prod", "production", "high").passed).toBe(false);
    expect(evaluateGate(report, "prod", "production", "off").passed).toBe(true);
  });
  test("clean complete scan passes", () => {
    const r = buildReport(inv, parseAuditJson("{}"), sat);
    expect(r.scanStatus).toBe("complete");
    expect(evaluateGate(r, "all", "all", "low").passed).toBe(true);
  });
});

describe("bounded safe output", () => {
  test("huge lockfile/audit are refused", () => {
    expect(() => parseBunLock("x".repeat(20 * 1024 * 1024 + 1))).toThrow("lockfile_too_large");
    expect(parseAuditJson(" ".repeat(10 * 1024 * 1024 + 1))).toEqual({
      ok: false,
      reason: "audit_output_too_large",
    });
  });
  test("markdown escapes table/HTML characters from advisory titles", () => {
    const evil = parseAuditJson(
      JSON.stringify({
        "evil-parse": [
          {
            id: 1,
            url: "https://github.com/advisories/GHSA-2222-3333-4444",
            title: "<script>|x\nbad",
            severity: "high",
            vulnerable_versions: "<1.0.0",
          },
        ],
      }),
    );
    const md = renderMarkdown(buildReport(inv, evil, sat), [], null);
    expect(md).not.toContain("<script>");
    expect(md).toContain("\\|x bad");
  });
  test("ingest summary is capped and drops paths/titles", () => {
    const s = toIngestSummary(report);
    expect(s.findings.length).toBeLessThanOrEqual(500);
    expect(Object.keys(s.findings[0]!).sort()).toEqual([
      "advisory_id",
      "exposure",
      "package",
      "patched",
      "severity",
      "version",
    ]);
  });
});

describe("registry metadata is separate and conservative", () => {
  const gt = (a: string, b: string) => Bun.semver.order(a, b) > 0;
  test("deprecation and update", () => {
    const m = metadataFromRegistry(
      "a",
      "1.0.0",
      { "dist-tags": { latest: "2.0.0" }, versions: { "1.0.0": { deprecated: "use b" } } },
      gt,
    );
    expect(m).toMatchObject({ status: "ok", deprecated: "use b", updateAvailable: true });
  });
  test("missing metadata is unknown, not abandoned", () => {
    expect(metadataFromRegistry("a", "1.0.0", null, gt)).toMatchObject({
      status: "unavailable",
      updateAvailable: null,
      deprecated: null,
    });
  });
});

describe("OSV-Scanner cross-check", () => {
  const osv = (pkgs: { name: string; version: string; ids: string[] }[]) =>
    JSON.stringify({
      results: [
        {
          packages: pkgs.map((p) => ({
            package: { name: p.name, version: p.version },
            groups: [{ ids: p.ids }],
          })),
        },
      ],
    });
  test("classifies matches, OSV-only and unverifiable URL versions", () => {
    const r = crossCheckOsv(
      report,
      parseOsvJson(
        osv([
          { name: "evil-parse", version: "0.9.1", ids: ["GHSA-2222-3333-4444"] },
          { name: "shared-util", version: "1.0.0", ids: ["GHSA-aaaa-bbbb-cccc"] },
          {
            name: "xlsx",
            version: "https://cdn.sheetjs.com/xlsx-0.20.2/xlsx-0.20.2.tgz",
            ids: ["GHSA-4r6h-8v6p-xvw6"],
          },
        ]),
      ),
      "osv-scanner 2.3.3",
    );
    expect(r.scanStatus).toBe("complete");
    expect(r.osv!.entries.map((e) => e.status)).toEqual([
      "also_in_bun_audit",
      "osv_only",
      "unverifiable_version",
    ]);
  });
  test("failed/garbled OSV output makes the scan incomplete", () => {
    for (const t of ["", "oops", "{}"])
      expect(crossCheckOsv(report, parseOsvJson(t), "osv").scanStatus).toBe("incomplete");
  });
});
