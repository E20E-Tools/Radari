import { describe, expect, test } from "bun:test";
import { buildBackup } from "./data-safety";
import {
  checkComparisonUrl,
  compareRadars,
  comparisonHosts,
  matchKey,
  parseRadarExport,
  type ComparisonItem,
} from "./radar-comparison";

const it = (name: string, ring: ComparisonItem["ring"], id = name.toLowerCase()) => ({
  id,
  name,
  ring,
  quadrant: "tools",
});

describe("parseRadarExport", () => {
  test("public feed format", async () => {
    const r = await parseRadarExport(
      JSON.stringify({
        schemaVersion: "1.0",
        items: [
          { id: "k8s", name: "Kubernetes", ring: "adopt", quadrant: "platforms" },
          { id: "x", name: "", ring: "adopt" },
          { id: "y", name: "Bad ring", ring: "maybe" },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.source.format).toBe("public_feed");
    expect(r.source.items).toEqual([
      { id: "k8s", name: "Kubernetes", ring: "adopt", quadrant: "platforms" },
    ]);
    expect(r.source.skipped).toBe(2);
    expect(r.warnings[0]).toContain("2 entries were skipped");
  });
  test("full backup format is checksum-verified", async () => {
    const backup = await buildBackup(
      { title: "Other", logo: "" },
      [],
      [
        {
          ...it("Jenkins", "hold"),
          status: "no-change",
          tags: [],
          description: "",
          rationale: "",
          history: [],
        },
      ],
    );
    const good = await parseRadarExport(JSON.stringify(backup));
    expect(good.ok && good.source.format).toBe("backup");
    const tampered = await parseRadarExport(
      JSON.stringify({ ...backup, items: [{ ...backup.items[0], ring: "adopt" }] }),
    );
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(tampered.error).toContain("Checksum");
  });
  test("plain list; repeated names count once", async () => {
    const r = await parseRadarExport(JSON.stringify([it("Go", "adopt"), it("go ", "trial")]));
    expect(r.ok && r.source.items.length).toBe(1);
  });
  test("refuses non-JSON, unknown shapes and empty exports", async () => {
    expect((await parseRadarExport("nope")).ok).toBe(false);
    expect((await parseRadarExport('{"hello":1}')).ok).toBe(false);
    expect((await parseRadarExport("[]")).ok).toBe(false);
  });
});

describe("compareRadars", () => {
  const ours = [
    it("Kubernetes", "adopt"),
    it("Jenkins", "hold"),
    it("Rust", "trial"),
    it("COBOL", "hold"),
  ];
  const theirs = [
    it("kubernetes", "adopt", "k8s"),
    it("Jenkins", "adopt"),
    it("Rust", "assess"),
    it("Deno", "assess"),
  ];
  const c = compareRadars(ours, theirs);
  test("matches by name regardless of id and case", () => {
    expect(c.agreements.map((a) => a.name)).toEqual(["Kubernetes"]);
  });
  test("disagreements sorted by distance between rings", () => {
    expect(c.disagreements.map((d) => [d.name, d.ours.ring, d.theirs.ring, d.distance])).toEqual([
      ["Jenkins", "hold", "adopt", 3],
      ["Rust", "trial", "assess", 1],
    ]);
  });
  test("technologies only one side has", () => {
    expect(c.onlyOurs.map((o) => o.name)).toEqual(["COBOL"]);
    expect(c.onlyTheirs.map((o) => o.name)).toEqual(["Deno"]);
  });
  test("ring matrix and agreement rate", () => {
    expect(c.matrix.adopt.adopt).toBe(1);
    expect(c.matrix.hold.adopt).toBe(1);
    expect(c.matrix.trial.assess).toBe(1);
    expect(c.agreementRate).toBe(33);
    expect(compareRadars([], theirs).agreementRate).toBeNull();
  });
  test("matchKey ignores spacing, punctuation and accents but keeps C# and C++ apart", () => {
    expect(matchKey("Node.js")).toBe(matchKey("nodejs"));
    expect(matchKey("Café")).toBe(matchKey("cafe"));
    expect(matchKey("C#")).not.toBe(matchKey("C++"));
  });
});

describe("URL import checks", () => {
  const hosts = comparisonHosts(" radar.partner.example ,bad host,localhost, other.example ");
  test("allowlist parsing keeps only dotted host names", () => {
    expect(hosts).toEqual(["radar.partner.example", "other.example"]);
  });
  test("https, exact host, no credentials, no IP literal, default port only", () => {
    expect(
      checkComparisonUrl("https://radar.partner.example/api/public/radar", hosts),
    ).not.toBeNull();
    expect(checkComparisonUrl("http://radar.partner.example/x", hosts)).toBeNull();
    expect(checkComparisonUrl("https://evil.example/x", hosts)).toBeNull();
    expect(checkComparisonUrl("https://sub.radar.partner.example/x", hosts)).toBeNull();
    expect(checkComparisonUrl("https://u:p@radar.partner.example/x", hosts)).toBeNull();
    expect(checkComparisonUrl("https://radar.partner.example:8443/x", hosts)).toBeNull();
    expect(checkComparisonUrl("https://10.0.0.1/x", ["10.0.0.1"])).toBeNull();
    expect(checkComparisonUrl("not a url", hosts)).toBeNull();
  });
});
