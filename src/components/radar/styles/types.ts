import type { ReactNode } from "react";
import type { Category, RingId } from "@/lib/radar-types";
import type { PlottedBlip } from "@/lib/radar-geometry";
import type { IndicatorKind } from "@/lib/radar-indicators";

/** Props every style layer receives — identical for all styles. */
export interface StyleLayerProps {
  uid: string;
  categories: Category[];
  blips: PlottedBlip[];
  /** Visible indicator kinds per blip id (Overlay only; absent in some previews). */
  kinds?: ReadonlyMap<string, readonly IndicatorKind[]>;
  /** Hovered/focused blip id (Overlay only), for hover-linked decoration. */
  hoverId?: string | null;
}

export interface BlipShapeProps {
  uid: string;
  ring: RingId;
  r: number;
  active: boolean;
  /** Polar angle of the blip from the radar centre (radians); absent in previews. */
  angle?: number;
  /** SMIL begin offset that matches the 8 s sweep clock (e.g. "-3.2s"). */
  echoBegin?: string;
  /** Visible indicator kinds for this blip (e.g. "new"); styles may reflect them visually. */
  kinds?: readonly IndicatorKind[];
}

export interface QuadrantLabelProps {
  uid: string;
  index: number;
  x: number;
  y: number;
  /** Mid angle in radians. */
  angle: number;
  anchor: "start" | "middle" | "end";
  label: string;
  active: boolean;
  /** Text size factor on narrow radars (radarTextScale); 1 = drawn at its normal size. */
  k?: number;
}

export interface RadarStyleRenderer {
  /** Gradients/filters, defined once per chart. */
  Defs: (p: { uid: string }) => ReactNode;
  /** Ring bands, grid and static decoration, drawn under quadrant tints. */
  Background: (p: StyleLayerProps) => ReactNode;
  /** Decorative motion above hit areas (always pointer-events-none). */
  Overlay: (p: StyleLayerProps) => ReactNode;
  Blip: (p: BlipShapeProps) => ReactNode;
  QuadrantLabel: (p: QuadrantLabelProps) => ReactNode;
  /** Extra classes for ring labels. */
  ringLabelClass: string;
  /** Pulse keeps the sweep-synchronised blip echo. */
  echo: boolean;
  /** Opacity of the straight quadrant dividers (default 1); dividers always stay visible. */
  sectorLineOpacity?: number;
}
