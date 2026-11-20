import { useSyncExternalStore } from "react";
import {
  parseDetailStyle,
  parsePersonalRadarStyle,
  type PersonalRadarStyle,
  type RadarStyleId,
} from "@/lib/radar-style";

/**
 * Personal "Design Theme" layer. Purely visual: it only sets attributes on
 * <html> that CSS tokens and the background canvas read. Saved per browser.
 */
export const DESIGN_THEME_IDS = [
  "classic",
  "quantum",
  "circuit",
  "holo",
  "neural",
  "orbit",
  // Signature themes (radar-centric stage, entrance and paired radar style).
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
export type DesignThemeId = (typeof DESIGN_THEME_IDS)[number];
export type MotionLevel = "low" | "medium" | "high";
export const MOTION_LEVELS: MotionLevel[] = ["low", "medium", "high"];

export interface DesignPrefs {
  theme: DesignThemeId;
  motion: boolean;
  level: MotionLevel;
  /** Personal radar style; "site" follows the admin default. */
  radarStyle: PersonalRadarStyle;
  /** Personal detail-panel style; "site" follows the admin default. */
  detailStyle: import("@/lib/detail-style").PersonalDetailStyle;
  /** 3D Signature themes (Strata, City): show the home radar tilted (false = always flat). */
  stage3d: boolean;
}

export const DEFAULT_PREFS: DesignPrefs = {
  theme: "classic",
  motion: true,
  level: "medium",
  radarStyle: "site",
  detailStyle: "site",
  stage3d: true,
};
export const STORAGE_KEY = "radar-design-theme";

export interface DesignThemeMeta {
  id: DesignThemeId;
  name: string;
  description: string;
  /** Swatches shown on the preview card: primary, secondary, accent, background. */
  swatches: [string, string, string, string];
  /** Canvas palette (hex so canvas works everywhere). */
  palette: { bg: string; bgLight: string; a: string; b: string; c: string };
  displayFont: string;
  /** Signature themes get the home radar stage, entrance and blip life. */
  signature?: true;
  /** Radar style used when the personal radar style is "site". */
  radarStyle?: RadarStyleId;
  /** The home radar tilts in 3D by default (with a 3D/2D toggle). */
  stage3d?: true;
  /** Signature picker: one-line metaphor (EN/AR). */
  metaphor?: string;
  /** Signature picker hint: the mode the theme was designed around. */
  bestIn?: "dark" | "light" | "both";
}

export const DESIGN_THEMES: DesignThemeMeta[] = [
  {
    id: "classic",
    name: "Classic",
    description: "The current site look, unchanged.",
    swatches: ["#1f9d7a", "#e6f4ef", "#f2c14e", "#0f1a17"],
    palette: { bg: "#0f1a17", bgLight: "#f7fbf9", a: "#1f9d7a", b: "#4aa3df", c: "#f2c14e" },
    displayFont: "Space Grotesk",
  },
  {
    id: "quantum",
    name: "Quantum Nexus",
    description: "Deep-space network of glowing tech nodes and light pulses.",
    swatches: ["#22d3ee", "#8b5cf6", "#f472b6", "#070b1f"],
    palette: { bg: "#060a1c", bgLight: "#eef3ff", a: "#22d3ee", b: "#8b5cf6", c: "#f472b6" },
    displayFont: "Sora",
  },
  {
    id: "circuit",
    name: "Circuit Matrix",
    description: "PCB traces with data pulses racing between system hubs.",
    swatches: ["#22c55e", "#10b981", "#f59e0b", "#050807"],
    palette: { bg: "#040806", bgLight: "#f1f8f3", a: "#22c55e", b: "#10b981", c: "#f59e0b" },
    displayFont: "JetBrains Mono",
  },
  {
    id: "holo",
    name: "Holo Grid",
    description: "Synthwave horizon grid with floating transformation holograms.",
    swatches: ["#ec4899", "#22d3ee", "#a78bfa", "#120a2e"],
    palette: { bg: "#100828", bgLight: "#fbf2ff", a: "#ec4899", b: "#22d3ee", c: "#a78bfa" },
    displayFont: "Orbitron",
  },
  {
    id: "neural",
    name: "Neural Flow",
    description: "Bright frosted-glass daylight with a living Digital Core.",
    swatches: ["#2563eb", "#14b8a6", "#34d399", "#f4f8ff"],
    palette: { bg: "#0b1626", bgLight: "#f4f8ff", a: "#2563eb", b: "#14b8a6", c: "#34d399" },
    displayFont: "Sora",
  },
  {
    id: "orbit",
    name: "Digital Twin Orbit",
    description: "Isometric architecture stack, orbit rings and a radar sweep.",
    swatches: ["#f5b942", "#22d3ee", "#fbbf24", "#081127"],
    palette: { bg: "#070f24", bgLight: "#f8f6ef", a: "#f5b942", b: "#22d3ee", c: "#fbbf24" },
    displayFont: "Space Grotesk",
  },
  {
    id: "strata",
    name: "Architecture Strata",
    description: "The radar floats in 3D above Business, Data, Application and Technology layers.",
    swatches: ["#3b82f6", "#22d3ee", "#f5b942", "#0b1030"],
    palette: { bg: "#0b1030", bgLight: "#f7f9fd", a: "#3b82f6", b: "#22d3ee", c: "#f5b942" },
    displayFont: "Sora",
    signature: true,
    radarStyle: "strata",
    metaphor: "EA layers stacked beneath a floating radar.",
    bestIn: "dark",
    stage3d: true,
  },
  {
    id: "warp",
    name: "Warp Transformation",
    description: "Legacy to future at warp speed: a star tunnel streams out of the radar.",
    swatches: ["#e11d8f", "#7c3aed", "#06b6d4", "#07021a"],
    palette: { bg: "#07021a", bgLight: "#f6f2ff", a: "#e11d8f", b: "#7c3aed", c: "#06b6d4" },
    displayFont: "Orbitron",
    signature: true,
    radarStyle: "warp",
    metaphor: "Legacy to future at warp speed.",
    bestIn: "dark",
  },
  {
    id: "mission",
    name: "Mission Control",
    description: "The EA command centre: HUD bezel, live telemetry and target lock.",
    swatches: ["#34f5a4", "#ffb020", "#ff4d5e", "#020806"],
    palette: { bg: "#020806", bgLight: "#eef1ef", a: "#34f5a4", b: "#ffb020", c: "#ff4d5e" },
    displayFont: "JetBrains Mono",
    signature: true,
    radarStyle: "mission",
    metaphor: "The EA command centre, live.",
    bestIn: "dark",
  },
  {
    id: "galactic",
    name: "Galactic Core",
    description:
      "Your landscape as a galaxy: Adopt is the bright nucleus, Hold the cold outer rim.",
    swatches: ["#7c3aed", "#c7d2fe", "#fcd34d", "#05061a"],
    palette: { bg: "#05061a", bgLight: "#f8f3e6", a: "#7c3aed", b: "#c7d2fe", c: "#fcd34d" },
    displayFont: "Space Grotesk",
    signature: true,
    radarStyle: "galactic",
    metaphor: "Your technology landscape as a galaxy.",
    bestIn: "dark",
  },
  {
    id: "city",
    name: "Digital Twin City",
    description:
      "EA as city planning: districts, ring-roads and technology towers, tallest at the centre.",
    swatches: ["#22d3ee", "#fbbf24", "#a78bfa", "#060b16"],
    palette: { bg: "#060b16", bgLight: "#f3f6fa", a: "#22d3ee", b: "#fbbf24", c: "#a78bfa" },
    displayFont: "Sora",
    signature: true,
    radarStyle: "city",
    metaphor: "Enterprise architecture as city planning.",
    bestIn: "dark",
    stage3d: true,
  },
  {
    id: "tobe",
    name: "As-Is → To-Be",
    description:
      "A technical blueprint that a transformation sweep turns into a vivid, realised future.",
    swatches: ["#10b981", "#3b82f6", "#8b5cf6", "#0b2a4a"],
    palette: { bg: "#0b2a4a", bgLight: "#f7fafc", a: "#10b981", b: "#3b82f6", c: "#8b5cf6" },
    displayFont: "JetBrains Mono",
    signature: true,
    radarStyle: "tobe",
    metaphor: "A blueprint swept into the future state.",
    bestIn: "light",
  },
  {
    id: "chronos",
    name: "Chronos Evolution",
    description:
      "A living timeline: clock-dial rings and momentum trails show where technologies are heading.",
    swatches: ["#2dd4bf", "#f59e0b", "#64748b", "#0a0f1f"],
    palette: { bg: "#0a0f1f", bgLight: "#f7f1e3", a: "#2dd4bf", b: "#f59e0b", c: "#64748b" },
    displayFont: "Playfair Display",
    signature: true,
    radarStyle: "chronos",
    metaphor: "A living timeline of technology momentum.",
    bestIn: "dark",
  },
  {
    id: "mosaic",
    name: "Vision Mosaic",
    description:
      "National vision meets heritage: girih line-work, a turning shamsa and jewel-tone quadrants.",
    swatches: ["#d4a94f", "#2ec4b6", "#1e3a8a", "#04241f"],
    palette: { bg: "#04241f", bgLight: "#f6efe0", a: "#d4a94f", b: "#2ec4b6", c: "#1e3a8a" },
    displayFont: "Playfair Display",
    signature: true,
    radarStyle: "mosaic",
    metaphor: "National vision meets heritage geometry.",
    bestIn: "both",
  },
  {
    id: "reactor",
    name: "Fusion Reactor",
    description:
      "Transformation as energy: Adopt is the plasma core, rings are containment fields, shockwaves radiate out.",
    swatches: ["#06b6d4", "#d946ef", "#fb923c", "#030712"],
    palette: { bg: "#030712", bgLight: "#f4f7fa", a: "#06b6d4", b: "#d946ef", c: "#fb923c" },
    displayFont: "Orbitron",
    signature: true,
    radarStyle: "reactor",
    metaphor: "Transformation as energy from the core.",
    bestIn: "dark",
  },
  {
    id: "fabric",
    name: "Data Fabric",
    description:
      "An integrated data fabric: flowing light threads stream from Hold toward value at the centre.",
    swatches: ["#38bdf8", "#a78bfa", "#a3e635", "#050816"],
    palette: { bg: "#050816", bgLight: "#f8fafc", a: "#38bdf8", b: "#a78bfa", c: "#a3e635" },
    displayFont: "Sora",
    signature: true,
    radarStyle: "fabric",
    metaphor: "Everything connected, flowing toward value.",
    bestIn: "dark",
  },
  {
    id: "doppler",
    name: "Tech Doppler",
    description:
      "A weather radar for technology: a phosphor sweep reveals where change is concentrating.",
    swatches: ["#4ade80", "#facc15", "#ef4444", "#020a06"],
    palette: { bg: "#020a06", bgLight: "#eef0ee", a: "#4ade80", b: "#facc15", c: "#ef4444" },
    displayFont: "JetBrains Mono",
    signature: true,
    radarStyle: "doppler",
    metaphor: "A weather radar for technology storms.",
    bestIn: "dark",
  },
];

export const SIGNATURE_THEME_IDS: DesignThemeId[] = DESIGN_THEMES.filter((t) => t.signature).map(
  (t) => t.id,
);

export function designThemeMeta(id: DesignThemeId): DesignThemeMeta {
  const found = DESIGN_THEMES.find((t) => t.id === id);
  if (found) return found;
  return DESIGN_THEMES[0] as DesignThemeMeta;
}

export function isSignatureTheme(id: DesignThemeId): boolean {
  return designThemeMeta(id).signature === true;
}

/** Radar style paired with a design theme, or null (Classic and the original five). */
export function pairedRadarStyle(id: DesignThemeId): RadarStyleId | null {
  return designThemeMeta(id).radarStyle ?? null;
}

/** Themes whose home radar tilts in 3D by default (Strata, City). */
export function hasStage3d(id: DesignThemeId): boolean {
  return designThemeMeta(id).stage3d === true;
}

export function isDesignThemeId(v: unknown): v is DesignThemeId {
  return typeof v === "string" && (DESIGN_THEME_IDS as readonly string[]).includes(v);
}

/** Parse stored JSON defensively; anything invalid falls back to Classic defaults. */
export function parsePrefs(raw: string | null | undefined): DesignPrefs {
  if (!raw) return { ...DEFAULT_PREFS };
  try {
    const o = JSON.parse(raw) as Partial<Record<keyof DesignPrefs, unknown>>;
    return {
      theme: isDesignThemeId(o.theme) ? o.theme : DEFAULT_PREFS.theme,
      motion: typeof o.motion === "boolean" ? o.motion : DEFAULT_PREFS.motion,
      level: MOTION_LEVELS.includes(o.level as MotionLevel)
        ? (o.level as MotionLevel)
        : DEFAULT_PREFS.level,
      radarStyle: parsePersonalRadarStyle(o.radarStyle),
      detailStyle: parseDetailStyle(o.detailStyle),
      stage3d: typeof o.stage3d === "boolean" ? o.stage3d : DEFAULT_PREFS.stage3d,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const LEVEL_FACTOR: Record<MotionLevel, number> = { low: 0.5, medium: 1, high: 1.6 };

/**
 * Runs before hydration (inline in <head>) so the saved theme is applied
 * before first paint. Kept tiny and self-contained. Runs once per page load: the
 * router re-renders head scripts on client navigation, and a second run would put
 * Classic over the saved site theme (inner pages looked different from the home page).
 */
export const PRE_PAINT_SCRIPT = `(function(){if(typeof window!=="undefined"){if(window.__radarPrePaint)return;window.__radarPrePaint=1;}var d=document.documentElement;d.setAttribute("data-design-theme","classic");d.removeAttribute("data-design-signature");d.setAttribute("data-motion","on");d.setAttribute("data-motion-level","medium");})();`;

// ---- tiny external store ----
let current: DesignPrefs = DEFAULT_PREFS;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    current = { ...DEFAULT_PREFS };
  } catch {
    current = { ...DEFAULT_PREFS };
  }
}

export function applyPrefsToDocument(p: DesignPrefs) {
  const d = document.documentElement;
  d.setAttribute("data-design-theme", p.theme);
  if (isSignatureTheme(p.theme)) d.setAttribute("data-design-signature", "");
  else d.removeAttribute("data-design-signature");
  d.setAttribute("data-motion", p.motion ? "on" : "off");
  d.setAttribute("data-motion-level", p.level);
}

/** Saves to this browser and applies. */
export function setDesignPrefs(patch: Partial<DesignPrefs>) {
  void patch;
  update(DEFAULT_PREFS, false);
}

/** Applies for preview only; nothing is written until `setDesignPrefs`. */
export function previewDesignPrefs(patch: Partial<DesignPrefs>) {
  update(patch, false);
}

function update(patch: Partial<DesignPrefs>, persist: boolean) {
  load();
  current = parsePrefs(JSON.stringify({ ...current, ...patch }));
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Storage blocked (private mode): the choice still applies for this visit.
    }
  }
  const d = document.documentElement;
  d.classList.add("design-theme-transition");
  applyPrefsToDocument(current);
  window.setTimeout(() => d.classList.remove("design-theme-transition"), 450);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useDesignPrefs(): DesignPrefs {
  return useSyncExternalStore(
    subscribe,
    () => {
      load();
      return current;
    },
    () => DEFAULT_PREFS,
  );
}
