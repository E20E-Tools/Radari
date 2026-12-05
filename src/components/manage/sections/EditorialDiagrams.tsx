/**
 * Editorial diagrams for Settings -> System health -> Architecture & diagrams, drawn with the
 * diagram-design rules (orthogonal connectors, masked labels, at most 9 nodes and 2 accents).
 * They are inline SVG so they follow the site's colours, dark mode and fonts. The same
 * components render with fixed colours in scripts/diagrams/editorial-preview.tsx, which feeds
 * the diagram-design checkers. The domain map's numbers and arrows come from the generated
 * schema files, so they follow every regenerated schema diagram.
 */
import type { ReactNode } from "react";
import type { SchemaDomain } from "@/lib/schema-domains";
import {
  SITE_PALETTE,
  domainMapModel,
  type ArrowSpec,
  type DiagramPalette,
  type DomainMapData,
} from "./editorial-diagrams.model";

type Treatment = "plain" | "focal" | "store" | "outside";

interface NodeSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
  name: string;
  sub: string;
  kind?: Treatment;
}

interface ZoneSpec {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

const CHAR = 8 * 0.62;
const labelWidth = (text: string) => Math.ceil(text.length * CHAR) + 8;

function Zone({ z, p }: { z: ZoneSpec; p: DiagramPalette }) {
  const w = labelWidth(z.label) - 2;
  return (
    <g>
      <rect
        x={z.x}
        y={z.y}
        width={z.w}
        height={z.h}
        rx={8}
        fill={p.ink}
        fillOpacity={0.02}
        stroke={p.ink}
        strokeOpacity={0.14}
        strokeWidth={0.8}
        strokeDasharray="5,4"
      />
      <rect x={z.x + 12} y={z.y + 4} width={w} height={12} rx={2} fill={p.paper} />
      <text
        x={z.x + 12 + w / 2}
        y={z.y + 13}
        fill={p.soft}
        fontSize={7}
        fontFamily={p.mono}
        textAnchor="middle"
        letterSpacing="0.14em"
      >
        {z.label}
      </text>
    </g>
  );
}

function Arrow({ a, id, p }: { a: ArrowSpec; id: string; p: DiagramPalette }) {
  return (
    <path
      d={a.d}
      fill="none"
      stroke={a.accent ? p.accent : p.muted}
      strokeWidth={a.accent ? 1.6 : 1.2}
      strokeDasharray={a.dashed ? "5,4" : undefined}
      markerEnd={`url(#${id}-${a.accent ? "arrow-accent" : "arrow"})`}
    />
  );
}

function ArrowLabel({ a, p }: { a: ArrowSpec; p: DiagramPalette }) {
  const w = labelWidth(a.label);
  const x = a.place === "above" ? a.lx - w / 2 : a.lx;
  return (
    <g>
      <rect x={x} y={a.ly} width={w} height={12} rx={2} fill={p.paper} />
      <text
        x={x + w / 2}
        y={a.ly + 9}
        fill={a.accent ? p.accent : p.soft}
        fontSize={8}
        fontFamily={p.mono}
        textAnchor="middle"
        letterSpacing="0.06em"
      >
        {a.label}
      </text>
    </g>
  );
}

function Node({ n, p }: { n: NodeSpec; p: DiagramPalette }) {
  const kind = n.kind ?? "plain";
  const stroke = kind === "focal" ? p.accent : kind === "outside" ? p.muted : p.ink;
  const strokeOpacity = kind === "focal" ? 1 : kind === "outside" ? 1 : 0.55;
  const fill = kind === "focal" ? p.accent : p.ink;
  const fillOpacity = kind === "focal" ? 0.08 : kind === "store" ? 0.04 : 0;
  const tagW = Math.max(24, Math.ceil(n.tag.length * 7 * 0.62) + 10);
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  return (
    <g>
      <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={6} fill={p.paper} />
      <rect
        x={n.x}
        y={n.y}
        width={n.w}
        height={n.h}
        rx={6}
        fill={fill}
        fillOpacity={fillOpacity}
        stroke={stroke}
        strokeOpacity={strokeOpacity}
        strokeWidth={kind === "focal" ? 1.4 : 1}
        strokeDasharray={kind === "outside" ? "4,3" : undefined}
      />
      <rect
        x={n.x + 8}
        y={n.y + 6}
        width={tagW}
        height={12}
        rx={2}
        fill="none"
        stroke={kind === "focal" ? p.accent : p.muted}
        strokeOpacity={0.6}
        strokeWidth={0.8}
      />
      <text
        x={n.x + 8 + tagW / 2}
        y={n.y + 15}
        fill={kind === "focal" ? p.accent : p.muted}
        fontSize={7}
        fontFamily={p.mono}
        textAnchor="middle"
        letterSpacing="0.08em"
      >
        {n.tag}
      </text>
      <text
        x={cx}
        y={cy + 6}
        fill={p.ink}
        fontSize={12}
        fontWeight={600}
        fontFamily={p.sans}
        textAnchor="middle"
      >
        {n.name}
      </text>
      <text x={cx} y={cy + 22} fill={p.muted} fontSize={9} fontFamily={p.mono} textAnchor="middle">
        {n.sub}
      </text>
    </g>
  );
}

function LegendSwatch({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return <g transform={`translate(${x} ${y})`}>{children}</g>;
}

interface FrameProps {
  id: string;
  title: string;
  desc: string;
  height: number;
  p: DiagramPalette;
  zones: ZoneSpec[];
  arrows: ArrowSpec[];
  nodes: NodeSpec[];
  legend: { kind: "accent" | "arrow" | "dashed" | "zone"; text: string }[];
}

function Frame({ id, title, desc, height, p, zones, arrows, nodes, legend }: FrameProps) {
  const legendY = height - 36;
  return (
    <svg
      viewBox={`0 0 1000 ${height}`}
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-labelledby={`${id}-title ${id}-desc`}
      style={{ width: "100%", minWidth: 1000, display: "block" }}
    >
      <title id={`${id}-title`}>{title}</title>
      <desc id={`${id}-desc`}>{desc}</desc>
      <defs>
        <marker id={`${id}-arrow`} markerWidth={8} markerHeight={6} refX={7} refY={3} orient="auto">
          <polygon points="0 0, 8 3, 0 6" fill={p.muted} />
        </marker>
        <marker
          id={`${id}-arrow-accent`}
          markerWidth={8}
          markerHeight={6}
          refX={7}
          refY={3}
          orient="auto"
        >
          <polygon points="0 0, 8 3, 0 6" fill={p.accent} />
        </marker>
      </defs>
      <rect width="100%" height="100%" fill={p.paper} />
      {zones.map((z) => (
        <Zone key={z.label} z={z} p={p} />
      ))}
      {arrows.map((a) => (
        <Arrow key={a.d} a={a} id={id} p={p} />
      ))}
      {arrows.map((a) => (
        <ArrowLabel key={`l-${a.d}`} a={a} p={p} />
      ))}
      {nodes.map((n) => (
        <Node key={n.name} n={n} p={p} />
      ))}
      <line
        x1={40}
        y1={legendY - 16}
        x2={960}
        y2={legendY - 16}
        stroke={p.ink}
        strokeOpacity={0.1}
        strokeWidth={0.8}
      />
      <text
        x={40}
        y={legendY + 4}
        fill={p.muted}
        fontSize={8}
        fontFamily={p.mono}
        letterSpacing="0.14em"
      >
        LEGEND
      </text>
      {legend.map((item, i) => {
        const x = 120 + i * 220;
        return (
          <LegendSwatch key={item.text} x={x} y={legendY}>
            {item.kind === "accent" && (
              <rect
                x={0}
                y={-6}
                width={20}
                height={12}
                rx={3}
                fill={p.accent}
                fillOpacity={0.08}
                stroke={p.accent}
                strokeWidth={1.2}
              />
            )}
            {item.kind === "zone" && (
              <rect
                x={0}
                y={-6}
                width={20}
                height={12}
                rx={3}
                fill="none"
                stroke={p.ink}
                strokeOpacity={0.3}
                strokeWidth={0.8}
                strokeDasharray="5,4"
              />
            )}
            {(item.kind === "arrow" || item.kind === "dashed") && (
              <line
                x1={0}
                y1={0}
                x2={20}
                y2={0}
                stroke={p.muted}
                strokeWidth={1.2}
                strokeDasharray={item.kind === "dashed" ? "5,4" : undefined}
                markerEnd={`url(#${id}-arrow)`}
              />
            )}
            <text x={30} y={3} fill={p.muted} fontSize={9} fontFamily={p.sans}>
              {item.text}
            </text>
          </LegendSwatch>
        );
      })}
    </svg>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* System map                                                                                 */
/* ----------------------------------------------------------------------------------------- */

const SYSTEM_NODES: NodeSpec[] = [
  {
    x: 40,
    y: 56,
    w: 260,
    h: 64,
    tag: "USERS",
    name: "Visitors and members",
    sub: "public radar · signed-in roles",
    kind: "outside",
  },
  {
    x: 600,
    y: 56,
    w: 160,
    h: 64,
    tag: "CRON",
    name: "Scheduler",
    sub: "Vercel Cron or any",
    kind: "outside",
  },
  {
    x: 800,
    y: 56,
    w: 160,
    h: 64,
    tag: "EXT",
    name: "Outside services",
    sub: "AI, mail, chat, dev",
    kind: "outside",
  },
  {
    x: 40,
    y: 184,
    w: 480,
    h: 72,
    tag: "SPA",
    name: "Browser app",
    sub: "React 19 · TanStack Router · Tailwind v4",
  },
  {
    x: 600,
    y: 184,
    w: 360,
    h: 72,
    tag: "SSR",
    name: "Web server on Vercel",
    sub: "TanStack Start · server functions · /api/v1 · jobs",
  },
  { x: 40, y: 328, w: 180, h: 72, tag: "WSS", name: "Realtime", sub: "live radar per audience" },
  { x: 260, y: 328, w: 180, h: 72, tag: "AUTH", name: "Auth", sub: "password · Entra SSO · MFA" },
  {
    x: 480,
    y: 328,
    w: 240,
    h: 72,
    tag: "DB",
    name: "PostgreSQL",
    sub: "RLS on every table · definer RPCs",
    kind: "focal",
  },
  {
    x: 760,
    y: 328,
    w: 200,
    h: 72,
    tag: "FILES",
    name: "Storage (private)",
    sub: "branding · attachments",
    kind: "store",
  },
];

const SYSTEM_ARROWS: ArrowSpec[] = [
  { d: "M170,120 V184", label: "HTTPS", lx: 178, ly: 146, place: "right" },
  { d: "M680,120 V184", label: "BEARER SECRET", lx: 688, ly: 146, place: "right" },
  { d: "M880,184 V120", label: "ALLOWLIST", lx: 888, ly: 146, place: "right" },
  { d: "M520,220 H600", label: "SERVER FNS", lx: 560, ly: 200, place: "above" },
  { d: "M130,256 V328", label: "WSS", lx: 138, ly: 270, place: "right", dashed: true },
  { d: "M350,256 V328", label: "SIGN-IN", lx: 358, ly: 270, place: "right" },
  { d: "M500,256 V328", label: "AS THE USER", lx: 508, ly: 270, place: "right", accent: true },
  { d: "M660,256 V328", label: "RLS / SERVICE", lx: 668, ly: 270, place: "right" },
  { d: "M860,256 V328", label: "SIGNED LINKS", lx: 868, ly: 270, place: "right" },
];

export function SystemMap({
  p = SITE_PALETTE,
  id = "system-map",
}: {
  p?: DiagramPalette;
  id?: string;
}) {
  return (
    <Frame
      id={id}
      title="Tech Radar system map"
      desc="Architecture of Tech Radar: the browser app reads and writes PostgreSQL directly as the signed-in person under row-level security, while the Vercel web server handles server functions, scheduled jobs, private storage and outside services."
      height={500}
      p={p}
      zones={[{ x: 24, y: 296, w: 952, h: 128, label: "SUPABASE" }]}
      arrows={SYSTEM_ARROWS}
      nodes={SYSTEM_NODES}
      legend={[
        { kind: "accent", text: "Where permissions are enforced" },
        { kind: "arrow", text: "Request direction" },
        { kind: "dashed", text: "Live updates" },
      ]}
    />
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Database domain map                                                                        */
/* ----------------------------------------------------------------------------------------- */

const COL = [40, 280, 520, 760] as const;
const ROW = [80, 240, 400] as const;
const NODE_W = 180;
const NODE_H = 72;

interface Place {
  col: 0 | 1 | 2 | 3;
  row: 0 | 1 | 2;
  tag: string;
  name: string;
}

const DOMAIN_PLACES: Record<SchemaDomain, Place> = {
  governance: { col: 0, row: 0, tag: "GOV", name: "Governance" },
  requests: { col: 1, row: 0, tag: "REQ", name: "Requests & reviews" },
  ai: { col: 2, row: 0, tag: "AI", name: "AI features" },
  usage: { col: 0, row: 1, tag: "USE", name: "Usage" },
  radar: { col: 1, row: 1, tag: "HUB", name: "Radar catalogue" },
  platform: { col: 2, row: 1, tag: "OPS", name: "Platform & ops" },
  messaging: { col: 0, row: 2, tag: "MSG", name: "Notifications" },
  access: { col: 1, row: 2, tag: "ACL", name: "Access & admin" },
  auth: { col: 3, row: 1, tag: "AUTH", name: "auth.users" },
};

export function DomainMap({
  data,
  p = SITE_PALETTE,
  id = "domain-map",
}: {
  data: DomainMapData;
  p?: DiagramPalette;
  id?: string;
}) {
  const { tables, summary, drawn, intoAuth } = domainMapModel(data);
  const nodes: NodeSpec[] = (Object.keys(DOMAIN_PLACES) as SchemaDomain[]).map((d) => {
    const place = DOMAIN_PLACES[d];
    const n = summary.tables[d];
    return {
      x: COL[place.col],
      y: ROW[place.row],
      w: NODE_W,
      h: NODE_H,
      tag: place.tag,
      name: place.name,
      sub:
        d === "auth"
          ? "Supabase sign-in"
          : `${n} ${n === 1 ? "table" : "tables"} · ${summary.inner[d]} inside`,
      kind: d === "radar" ? "focal" : d === "auth" ? "outside" : "plain",
    };
  });
  const arrows: ArrowSpec[] = drawn.map((link) => ({
    ...link.route,
    label: `${link.keys} ${link.keys === 1 ? "KEY" : "KEYS"}`,
  }));
  const keys = data.foreignKeys.length;
  return (
    <Frame
      id={id}
      title="Database domains and the keys between them"
      desc={`Database domain map: ${tables.length} tables in eight domains with ${keys} foreign keys; most links between domains point at the radar catalogue, and ${intoAuth} domains link to Supabase sign-in users.`}
      height={580}
      p={p}
      zones={[
        { x: 24, y: 48, w: 692, h: 448, label: "SCHEMA PUBLIC" },
        { x: 744, y: 208, w: 232, h: 136, label: "SCHEMA AUTH" },
      ]}
      arrows={arrows}
      nodes={nodes}
      legend={[
        { kind: "accent", text: "Most referenced domain" },
        { kind: "arrow", text: "Foreign keys, child to parent" },
        { kind: "zone", text: "Database schema" },
      ]}
    />
  );
}
