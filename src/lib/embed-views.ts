import { RINGS, type RadarItem, type RingId } from "./radar-types";

/**
 * Embeddable views, all served by the one framable `/embed` page (search parameters only, so the
 * frame-ancestors exception stays exactly `/embed`). Data comes from the public store the embed
 * page already reads (`public-read.ts`), never role-holder data.
 */
export const EMBED_VIEWS = ["radar", "quadrant", "ring", "tech"] as const;
export type EmbedView = (typeof EMBED_VIEWS)[number];

export interface EmbedOptions {
  view: EmbedView;
  theme: "light" | "dark";
  size: number;
  /** Radar view filters (existing parameters). */
  rings: RingId[];
  quadrants: string[];
  /** Quadrant view: the one quadrant id. */
  quadrant: string;
  /** Ring view: the one ring. */
  ring: RingId | "";
  /** Technology card: the item id. */
  item: string;
}

const ID_MAX = 200;
const id = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, ID_MAX) : "");
const list = (v: unknown) =>
  String(v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);

export const EMBED_SIZE = { min: 240, max: 1600, fallback: 600 };

export function parseEmbedSearch(raw: Record<string, unknown>): EmbedOptions {
  const view = (EMBED_VIEWS as readonly string[]).includes(String(raw["view"]))
    ? (raw["view"] as EmbedView)
    : "radar";
  const ring = RINGS.includes(raw["ring"] as RingId) ? (raw["ring"] as RingId) : "";
  return {
    view,
    theme: raw["theme"] === "dark" ? "dark" : "light",
    size: Math.max(
      EMBED_SIZE.min,
      Math.min(EMBED_SIZE.max, Number(raw["size"]) || EMBED_SIZE.fallback),
    ),
    rings: list(raw["rings"]).filter((r): r is RingId => RINGS.includes(r as RingId)),
    quadrants: list(raw["quadrants"] || raw["sections"]),
    quadrant: id(raw["quadrant"]),
    ring,
    item: id(raw["item"]),
  };
}

/** The technologies a view shows (public items only, as passed in). */
export function embedItems(items: readonly RadarItem[], o: EmbedOptions): RadarItem[] {
  switch (o.view) {
    case "quadrant":
      return items.filter((i) => i.quadrant === o.quadrant);
    case "ring":
      return items.filter((i) => i.ring === o.ring);
    case "tech":
      return items.filter((i) => i.id === o.item).slice(0, 1);
    default:
      return items.filter(
        (i) =>
          (!o.rings.length || o.rings.includes(i.ring)) &&
          (!o.quadrants.length || o.quadrants.includes(i.quadrant)),
      );
  }
}

/** True when the view names what it needs (a quadrant, a ring or a technology). */
export function embedComplete(o: Pick<EmbedOptions, "view" | "quadrant" | "ring" | "item">) {
  if (o.view === "quadrant") return !!o.quadrant;
  if (o.view === "ring") return !!o.ring;
  if (o.view === "tech") return !!o.item;
  return true;
}

/** Canonical embed URL: only the parameters the chosen view uses. */
export function embedUrl(origin: string, o: Partial<EmbedOptions> & { view: EmbedView }): string {
  const p = new URLSearchParams();
  if (o.view !== "radar") p.set("view", o.view);
  p.set("theme", o.theme === "dark" ? "dark" : "light");
  if (o.view !== "tech") p.set("size", String(o.size ?? EMBED_SIZE.fallback));
  if (o.view === "quadrant" && o.quadrant) p.set("quadrant", o.quadrant);
  if (o.view === "ring" && o.ring) p.set("ring", o.ring);
  if (o.view === "tech" && o.item) p.set("item", o.item);
  if (o.view === "radar") {
    if (o.rings?.length) p.set("rings", o.rings.join(","));
    if (o.quadrants?.length) p.set("quadrants", o.quadrants.join(","));
  }
  return `${origin}/embed?${p.toString()}`;
}

/** Suggested frame height for a view (a card is short; radar views need room for the chart). */
export function embedHeight(o: Pick<EmbedOptions, "view" | "size">): number {
  if (o.view === "tech") return 260;
  if (o.view === "radar") return o.size + 100;
  return o.size + 320;
}

const attr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The copy-and-paste iframe snippet. Every attribute value is HTML-escaped. */
export function embedSnippet(url: string, o: Pick<EmbedOptions, "view" | "size">, title: string) {
  const width = o.view === "tech" ? 360 : o.size;
  return `<iframe src="${attr(url)}" width="${width}" height="${embedHeight(o)}" title="${attr(
    title,
  )}" loading="lazy" style="border:0"></iframe>`;
}
