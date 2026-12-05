import type { ReactNode } from "react";
import { Database, Network } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { SchemaDomain } from "@/lib/schema-domains";
import schemaStats from "../../../../diagrams/database-schema-stats.json";
import drawnForeignKeys from "../../../../diagrams/database-schema-fks.json";
import { SettingsCard } from "../settings-ui";
import { DomainMap, SystemMap } from "./EditorialDiagrams";
import { domainMapModel } from "./editorial-diagrams.model";

const DOMAIN_LABEL: Record<SchemaDomain, string> = {
  governance: "Governance",
  requests: "Requests & reviews",
  radar: "Radar catalogue",
  usage: "Usage",
  access: "Access & admin",
  ai: "AI features",
  messaging: "Notifications",
  platform: "Platform & ops",
  auth: "auth.users",
};

const domainData = { unlinked: schemaStats.unlinked, foreignKeys: drawnForeignKeys };

/** Horizontal scroll stays inside the card on narrow screens; the page never scrolls sideways. */
function DiagramScroller({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div
      className="overflow-x-auto rounded-lg border border-border focus-visible:outline-2 focus-visible:outline-ring"
      tabIndex={0}
      role="region"
      aria-label={label}
    >
      {children}
    </div>
  );
}

export function SystemMapCard() {
  const { tx } = useI18n();
  return (
    <SettingsCard
      title={tx("System map")}
      icon={Network}
      layout="stack"
      description={tx(
        "The browser reads and writes the database directly as the signed-in person, so row-level security in PostgreSQL is where permissions are enforced. The web server adds server functions, scheduled jobs, private files and outside services.",
      )}
    >
      <DiagramScroller label={tx("System map, scrollable")}>
        <SystemMap />
      </DiagramScroller>
      <p className="text-xs text-muted-foreground">
        {tx(
          "Simplified from the system architecture diagram below: the server's live admin session check against Auth and each outside service are drawn there in full.",
        )}
      </p>
    </SettingsCard>
  );
}

export function DomainMapCard() {
  const { tx } = useI18n();
  const { tables, summary, drawn, undrawn } = domainMapModel(domainData);
  const domains = (Object.keys(DOMAIN_LABEL) as SchemaDomain[]).filter((d) => d !== "auth");
  return (
    <SettingsCard
      title={tx("Database domains")}
      icon={Database}
      layout="stack"
      description={tx(
        "{tables} tables grouped by the start of their names into eight domains. Each box shows its tables and the foreign keys that stay inside it; arrows count the keys between domains.",
        { tables: tables.length },
      )}
    >
      <DiagramScroller label={tx("Database domain map, scrollable")}>
        <DomainMap data={domainData} />
      </DiagramScroller>
      {undrawn.length > 0 && (
        <p role="status" className="text-sm text-destructive">
          {tx("Links not drawn yet: {links}. Add a route for them in EditorialDiagrams.tsx.", {
            links: undrawn
              .map((l) => `${DOMAIN_LABEL[l.from]} → ${DOMAIN_LABEL[l.to]} (${l.keys})`)
              .join(", "),
          })}
        </p>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium pointer-coarse:min-h-11">
          {tx("Domains and links as a table")}
        </summary>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">
              {tx("Tables and foreign keys per database domain")}
            </caption>
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="py-2 pe-4 text-start font-medium">
                  {tx("Domain")}
                </th>
                <th scope="col" className="py-2 pe-4 text-end font-medium">
                  {tx("Tables")}
                </th>
                <th scope="col" className="py-2 pe-4 text-end font-medium">
                  {tx("Keys inside")}
                </th>
                <th scope="col" className="py-2 text-start font-medium">
                  {tx("Keys to other domains")}
                </th>
              </tr>
            </thead>
            <tbody>
              {domains.map((d) => {
                const out = [...drawn, ...undrawn].filter((l) => l.from === d);
                return (
                  <tr key={d} className="border-b border-border last:border-0">
                    <th scope="row" className="py-2 pe-4 text-start font-medium">
                      {tx(DOMAIN_LABEL[d])}
                    </th>
                    <td className="py-2 pe-4 text-end tabular-nums">{summary.tables[d]}</td>
                    <td className="py-2 pe-4 text-end tabular-nums">{summary.inner[d]}</td>
                    <td className="py-2 text-muted-foreground">
                      {out.length === 0
                        ? tx("None")
                        : out.map((l) => `${DOMAIN_LABEL[l.to]} (${l.keys})`).join(", ")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </SettingsCard>
  );
}
