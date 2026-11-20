/**
 * Radar visual styles. Purely presentational: a style only changes how the
 * radar is drawn (shape language and effects), never which data is shown or
 * who may see it.
 */
export const RADAR_STYLE_IDS = [
  "pulse",
  "neon",
  "glass",
  "constellation",
  "blueprint",
  // Signature styles: paired with Signature design themes (personal only).
  "strata",
  "warp",
  "mission",
  "galactic",
  "city",
  "tobe",
  "chronos",
  "mosaic",
  "reactor",
  "fabric",
  "doppler",
] as const;
export type RadarStyleId = (typeof RADAR_STYLE_IDS)[number];
export const DEFAULT_RADAR_STYLE: RadarStyleId = "pulse";

/** Personal choice: a concrete style, or "site" to follow the admin default. */
export type PersonalRadarStyle = RadarStyleId | "site";

export interface RadarStyleMeta {
  id: RadarStyleId;
  name: string;
  description: string;
  /** Preview swatches as CSS colours/variables (rings, accent, background). */
  swatches: [string, string, string];
  /**
   * Signature styles belong to a Signature design theme. They are personal
   * choices only: the site-wide default stays one of the original five, which
   * is what the public settings projection accepts.
   */
  signature?: true;
}

export const RADAR_STYLES: RadarStyleMeta[] = [
  {
    id: "pulse",
    name: "Pulse",
    description: "Soft ring gradients with a rotating sweep and blip echoes.",
    swatches: ["var(--ring-adopt)", "var(--primary)", "var(--card)"],
  },
  {
    id: "neon",
    name: "Neon HUD",
    description: "Command-center look: glowing rings, degree ticks and hexagon blips.",
    swatches: ["var(--primary)", "var(--ring-trial)", "var(--foreground)"],
  },
  {
    id: "glass",
    name: "Glass Orbit",
    description: "Frosted translucent bands, orbit lines and glossy orb blips.",
    swatches: ["var(--ring-trial)", "var(--muted)", "var(--card)"],
  },
  {
    id: "constellation",
    name: "Neural Constellation",
    description: "Star field with technologies linked as a glowing network.",
    swatches: ["var(--ring-assess)", "var(--primary)", "var(--background)"],
  },
  {
    id: "blueprint",
    name: "Blueprint",
    description: "Engineering grid with ring-coded shapes — print and colour-blind friendly.",
    swatches: ["var(--ring-hold)", "var(--border)", "var(--background)"],
  },
  {
    id: "strata",
    name: "Architecture Strata",
    description: "Layered glass bands, load-bearing beams and extruded cube blips.",
    swatches: ["var(--ring-adopt)", "var(--primary)", "var(--card)"],
    signature: true,
  },
  {
    id: "warp",
    name: "Warp Transformation",
    description: "Counter-rotating time tracks, chromatic rims and comet blips.",
    swatches: ["var(--ring-trial)", "var(--primary)", "var(--background)"],
    signature: true,
  },
  {
    id: "mission",
    name: "Mission Control",
    description: "Phosphor HUD rings, 5° ticks and a sweep that lights each blip.",
    swatches: ["var(--primary)", "var(--ring-assess)", "var(--background)"],
    signature: true,
  },
  {
    id: "galactic",
    name: "Galactic Core",
    description: "Star-dust orbital belts, nebula quadrants and twinkling star blips.",
    swatches: ["var(--ring-adopt)", "var(--primary)", "var(--background)"],
    signature: true,
  },
  {
    id: "city",
    name: "Digital Twin City",
    description: "Ring-roads with traffic, district plates and building blips.",
    swatches: ["var(--primary)", "var(--ring-adopt)", "var(--card)"],
    signature: true,
  },
  {
    id: "tobe",
    name: "As-Is → To-Be",
    description: "Blueprint drafting that a rotating transformation sweep turns to colour.",
    swatches: ["var(--ring-adopt)", "var(--ring-assess)", "var(--background)"],
    signature: true,
  },
  {
    id: "chronos",
    name: "Chronos Evolution",
    description: "Clock-dial rings, a gold second hand and momentum trails for moved technologies.",
    swatches: ["var(--ring-adopt)", "var(--ring-trial)", "var(--background)"],
    signature: true,
  },
  {
    id: "mosaic",
    name: "Vision Mosaic",
    description: "Girih pattern bands, a turning 16-point rosette and 8-point star blips.",
    swatches: ["var(--ring-adopt)", "var(--ring-trial)", "var(--background)"],
    signature: true,
  },
  {
    id: "reactor",
    name: "Fusion Reactor",
    description: "Plasma core, containment-field rings, shockwaves and hexagonal energy cells.",
    swatches: ["var(--ring-trial)", "var(--ring-assess)", "var(--background)"],
    signature: true,
  },
  {
    id: "fabric",
    name: "Data Fabric",
    description: "Flowing light threads, a woven mesh between nodes and travelling data packets.",
    swatches: ["var(--ring-adopt)", "var(--ring-assess)", "var(--background)"],
    signature: true,
  },
  {
    id: "doppler",
    name: "Tech Doppler",
    description: "Weather-radar scope: azimuth ticks, phosphor sweep and a density heatmap.",
    swatches: ["var(--ring-adopt)", "var(--ring-hold)", "var(--background)"],
    signature: true,
  },
];

/** Styles an administrator may choose as the site default (never Signature styles). */
export const SITE_RADAR_STYLES = RADAR_STYLES.filter((s) => !s.signature);

export function isRadarStyleId(v: unknown): v is RadarStyleId {
  return typeof v === "string" && (RADAR_STYLE_IDS as readonly string[]).includes(v);
}

/** Anything unknown falls back to Pulse. */
export function parseRadarStyle(v: unknown): RadarStyleId {
  return isRadarStyleId(v) ? v : DEFAULT_RADAR_STYLE;
}

export function parsePersonalRadarStyle(v: unknown): PersonalRadarStyle {
  return isRadarStyleId(v) ? v : "site";
}

/** Personal detail-panel style: a known id, else "site". */
export { parsePersonalDetailStyle as parseDetailStyle } from "@/lib/detail-style";

/**
 * Resolution order: a concrete personal choice, else the active design theme's
 * paired style (Signature themes only), else the site default, else Pulse.
 */
export function resolveRadarStyle(
  personal: unknown,
  siteDefault: unknown,
  themePaired?: RadarStyleId | null,
): RadarStyleId {
  if (isRadarStyleId(personal)) return personal;
  if (themePaired && isRadarStyleId(themePaired)) return themePaired;
  return parseRadarStyle(siteDefault);
}
