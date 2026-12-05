/**
 * Data side of the editorial diagrams (EditorialDiagrams.tsx): palettes, the drawn routes of
 * the domain map and the model that joins them to the generated schema files.
 */
import {
  domainSummary,
  schemaTableNames,
  type DomainLink,
  type SchemaDomain,
} from "@/lib/schema-domains";

export interface DiagramPalette {
  paper: string;
  ink: string;
  muted: string;
  soft: string;
  accent: string;
  sans: string;
  mono: string;
}

/** Site palette: CSS variables, so light, dark and colour themes apply without redrawing. */
export const SITE_PALETTE: DiagramPalette = {
  paper: "var(--card)",
  ink: "var(--foreground)",
  muted: "var(--muted-foreground)",
  soft: "var(--muted-foreground)",
  accent: "var(--primary)",
  sans: "var(--font-sans)",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};

/** Light-theme values of the same tokens, for the offline checkers and PNG previews. */
export const CHECK_PALETTE: DiagramPalette = {
  paper: "#ffffff",
  ink: "#07120d",
  muted: "#566860",
  soft: "#566860",
  accent: "#007e57",
  sans: "'DM Sans', ui-sans-serif, system-ui, sans-serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};

export interface ArrowSpec {
  d: string;
  label: string;
  /** Label anchor: x is the start of the mask for "right" labels, its centre for "above". */
  lx: number;
  ly: number;
  place: "above" | "right";
  accent?: boolean;
  dashed?: boolean;
}

export type RouteSpec = Omit<ArrowSpec, "label">;

/** Drawn route for each domain pair; a pair the data has but this table lacks is reported. */
export const DOMAIN_ROUTES: Readonly<Record<string, RouteSpec>> = {
  "governance>requests": { d: "M220,116 H280", lx: 250, ly: 96, place: "above" },
  "governance>radar": {
    d: "M130,152 V196 Q130,204 138,204 H332 Q340,204 340,212 V240",
    lx: 236,
    ly: 184,
    place: "above",
  },
  "requests>radar": { d: "M400,152 V240", lx: 408, ly: 190, place: "right" },
  "requests>auth": {
    d: "M460,116 H482 Q490,116 490,124 V184 Q490,192 498,192 H842 Q850,192 850,200 V240",
    lx: 670,
    ly: 172,
    place: "above",
  },
  "usage>radar": { d: "M220,276 H280", lx: 250, ly: 256, place: "above" },
  "access>radar": { d: "M370,400 V312", lx: 378, ly: 350, place: "right" },
  "access>auth": { d: "M460,436 H842 Q850,436 850,428 V312", lx: 650, ly: 416, place: "above" },
  "platform>auth": { d: "M700,276 H760", lx: 730, ly: 256, place: "above" },
};

export const DRAWN_DOMAIN_LINKS = Object.keys(DOMAIN_ROUTES);

export interface DomainMapData {
  unlinked: Record<string, readonly string[]>;
  foreignKeys: readonly { from: string; to: string }[];
}

export interface DrawnLink extends DomainLink {
  route: RouteSpec;
}

export function domainMapModel(data: DomainMapData) {
  const tables = schemaTableNames(data.unlinked, data.foreignKeys);
  const summary = domainSummary(tables, data.foreignKeys);
  const drawn: DrawnLink[] = [];
  const undrawn: DomainLink[] = [];
  for (const link of summary.links) {
    const route = DOMAIN_ROUTES[`${link.from}>${link.to}`];
    if (route) drawn.push({ ...link, route });
    else undrawn.push(link);
  }
  const intoAuth = new Set<SchemaDomain>(
    summary.links.filter((l) => l.to === "auth").map((l) => l.from),
  ).size;
  return { tables, summary, drawn, undrawn, intoAuth };
}
