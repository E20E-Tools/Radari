import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import schemaStats from "../../../../diagrams/database-schema-stats.json";
import foreignKeys from "../../../../diagrams/database-schema-fks.json";
import {
  domainSummary,
  schemaDomain,
  schemaTableNames,
  SCHEMA_DOMAINS,
} from "@/lib/schema-domains";
import { DomainMap, SystemMap } from "./EditorialDiagrams";
import { CHECK_PALETTE, DRAWN_DOMAIN_LINKS, domainMapModel } from "./editorial-diagrams.model";

const data = { unlinked: schemaStats.unlinked, foreignKeys };

describe("schema domains", () => {
  test("every table lands in exactly one domain", () => {
    const tables = schemaTableNames(data.unlinked, foreignKeys);
    expect(tables.length).toBe(schemaStats.tables);
    const { tables: perDomain } = domainSummary(tables, foreignKeys);
    const publicTotal = SCHEMA_DOMAINS.filter((d) => d !== "auth").reduce(
      (n, d) => n + perDomain[d],
      0,
    );
    expect(publicTotal).toBe(schemaStats.tables);
    expect(perDomain.auth).toBe(1);
  });

  test("keys inside domains plus keys between them equal every drawn key", () => {
    const { inner, links } = domainSummary(
      schemaTableNames(data.unlinked, foreignKeys),
      foreignKeys,
    );
    const total =
      SCHEMA_DOMAINS.reduce((n, d) => n + inner[d], 0) + links.reduce((n, l) => n + l.keys, 0);
    expect(total).toBe(foreignKeys.length);
    expect(total).toBe(schemaStats.foreign_keys);
  });

  test("prefix rules", () => {
    expect(schemaDomain("public.technology_requests")).toBe("requests");
    expect(schemaDomain("technology_lifecycle")).toBe("radar");
    expect(schemaDomain("technology_access_state")).toBe("access");
    expect(schemaDomain("gov_items")).toBe("governance");
    expect(schemaDomain("auth.users")).toBe("auth");
    expect(schemaDomain("something_new")).toBe("platform");
  });
});

describe("committed copies on GitHub", () => {
  test("diagrams/*.svg match the current render (run scripts/diagrams/editorial-preview.tsx)", async () => {
    const { editorialSvgs } = await import("../../../../scripts/diagrams/editorial-preview");
    for (const f of editorialSvgs()) {
      const committed = readFileSync(
        new URL(`../../../../diagrams/${f.slug}.svg`, import.meta.url),
        "utf8",
      ).replace(/\r\n/g, "\n");
      expect(committed).toBe(f.svg);
    }
  });
});

describe("domain map", () => {
  test("every link between domains has a drawn route", () => {
    const { undrawn, drawn } = domainMapModel(data);
    expect(undrawn).toEqual([]);
    expect(drawn.length).toBeLessThanOrEqual(12);
    for (const l of drawn) expect(DRAWN_DOMAIN_LINKS).toContain(`${l.from}>${l.to}`);
  });

  test("the radar catalogue is the most referenced domain, as the accent claims", () => {
    const { summary } = domainMapModel(data);
    const incoming = new Map<string, number>();
    for (const l of summary.links) incoming.set(l.to, (incoming.get(l.to) ?? 0) + l.keys);
    const top = Math.max(...incoming.values());
    expect(incoming.get("radar")).toBe(top);
  });

  test("renders an accessible figure with prefixed ids and the data's counts", () => {
    const html = renderToStaticMarkup(<DomainMap data={data} p={CHECK_PALETTE} id="dm" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-labelledby="dm-title dm-desc"');
    expect(html).toContain('id="dm-arrow"');
    expect(html).toContain(`${schemaStats.tables} tables in eight domains`);
    expect(html).not.toContain("undefined");
  });

  test("system map stays within the node and accent budget", () => {
    const html = renderToStaticMarkup(<SystemMap p={CHECK_PALETTE} id="sm" />);
    const nodes = html.match(/rx="6"/g)?.length ?? 0;
    expect(nodes / 2).toBeLessThanOrEqual(9);
    expect(html.match(/url\(#sm-arrow-accent\)/g)?.length ?? 0).toBeLessThanOrEqual(1);
  });
});
