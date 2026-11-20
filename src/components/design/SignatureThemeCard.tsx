import { useI18n } from "@/lib/i18n";
import { useId } from "react";
import { Check, Moon, Sparkles, Sun, SunMoon } from "lucide-react";
import type { DesignThemeMeta } from "@/lib/design-theme";
import { RADAR_STYLE_RENDERERS } from "@/components/radar/styles";
import { VB, type PlottedBlip } from "@/lib/radar-geometry";
import type { RingId } from "@/lib/radar-types";
import type { IndicatorKind } from "@/lib/radar-indicators";
import { SceneCanvas } from "./SceneCanvas";
import { previewHandlers } from "./theme-preview";
import { Button } from "@/components/ui/button";

const CATS = ["a", "b", "c", "d"].map((id) => ({ id, name: id }));
const RING_MID: Record<RingId, number> = { adopt: 42, trial: 98, assess: 154, hold: 211 };
// Twelve fixed sample blips: three per ring, spread across the four quadrants.
const SAMPLE: [RingId, number][] = [
  ["adopt", 200],
  ["adopt", 290],
  ["adopt", 60],
  ["trial", 160],
  ["trial", 250],
  ["trial", 340],
  ["assess", 120],
  ["assess", 215],
  ["assess", 315],
  ["hold", 25],
  ["hold", 145],
  ["hold", 235],
];
const QUAD = (deg: number) =>
  deg >= 180 && deg < 270 ? "a" : deg >= 270 ? "b" : deg < 90 ? "c" : "d";
const SAMPLE_BLIPS = SAMPLE.map(([ring, deg], i) => {
  const a = (deg * Math.PI) / 180;
  return {
    x: Math.round(Math.cos(a) * RING_MID[ring]),
    y: Math.round(Math.sin(a) * RING_MID[ring]),
    index: i + 1,
    item: { id: `s${i}`, ring, quadrant: QUAD(deg), name: "", status: "unchanged" },
  };
}) as unknown as PlottedBlip[];

/** Sample change markers so styles that reflect them (City scaffolds) show it alive. */
const SAMPLE_KINDS: Record<string, IndicatorKind[]> = {
  s4: ["new"],
  s7: ["moved-in"],
  s1: ["moved-in"],
  s10: ["moved-out"],
};
const SAMPLE_KIND_MAP: ReadonlyMap<string, readonly IndicatorKind[]> = new Map(
  Object.entries(SAMPLE_KINDS),
);

/** Live mini radar drawn by the theme's own renderer (decorative). */
function MiniRadar({ meta }: { meta: DesignThemeMeta }) {
  const uid = `sg${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const S = RADAR_STYLE_RENDERERS[meta.radarStyle ?? "pulse"];
  return (
    <svg
      viewBox={`${VB.x + 40} ${VB.y} ${VB.w - 80} ${VB.h}`}
      className="relative h-full! w-full!"
      aria-hidden="true"
      data-radar-style={meta.radarStyle}
    >
      <defs>
        <S.Defs uid={uid} />
      </defs>
      <S.Background uid={uid} categories={CATS} blips={SAMPLE_BLIPS} />
      <S.Overlay uid={uid} categories={CATS} blips={SAMPLE_BLIPS} kinds={SAMPLE_KIND_MAP} />
      {SAMPLE_BLIPS.map((b, i) => (
        <g key={b.item.id} transform={`translate(${b.x},${b.y})`}>
          <g
            className="radar-blip-life"
            style={{ "--phase": `${-i * 0.35}s` } as React.CSSProperties}
          >
            <S.Blip
              uid={uid}
              ring={b.item.ring}
              r={9}
              active={false}
              angle={Math.atan2(b.y, b.x)}
              echoBegin={`${((((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360) / 360) * 8 - 8}s`}
              kinds={SAMPLE_KINDS[b.item.id] ?? []}
            />
          </g>
        </g>
      ))}
    </svg>
  );
}

const BEST = {
  dark: { Icon: Moon, en: "Best in dark" },
  light: { Icon: Sun, en: "Best in light" },
  both: { Icon: SunMoon, en: "Dark or light" },
} as const;

/** Larger gallery card for a Signature theme: scene + live mini radar + bilingual copy. */
export function SignatureThemeCard({
  meta,
  selected,
  dark,
  animate,
  factor,
  onPick,
  onPreview,
}: {
  meta: DesignThemeMeta;
  selected: boolean;
  dark: boolean;
  animate: boolean;
  factor: number;
  onPick: () => void;
  /** Hover/focus "Preview on radar": true while shown, false to revert. */
  onPreview?: (on: boolean) => void;
}) {
  const { tl, tx } = useI18n();
  const best = BEST[meta.bestIn ?? "both"];
  return (
    <Button
      variant="outline"
      type="button"
      aria-pressed={selected}
      onClick={onPick}
      {...previewHandlers(onPreview)}
      className={`group relative h-auto min-w-0 flex-col items-stretch gap-0 overflow-hidden rounded-lg border p-0 text-start whitespace-normal transition-all hover:-translate-y-0.5 focus-visible:outline-2 ${
        selected ? "border-primary ring-2 ring-primary" : "border-border"
      }`}
    >
      <div
        className="dt-scope relative h-52 overflow-hidden"
        data-design-theme={meta.id}
        style={{ background: "var(--background)" }}
      >
        <SceneCanvas
          theme={meta.id}
          dark={dark}
          factor={factor}
          animate={animate}
          labels={false}
          className="absolute inset-0 size-full"
        />
        <div className="absolute inset-0 p-2">
          <MiniRadar meta={meta} />
        </div>
      </div>
      <div className="bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-base font-semibold text-foreground">{meta.name}</span>
          {selected ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">
              <Check className="size-3" /> {tx("Selected")}
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
              <Sparkles className="size-3" aria-hidden /> {tx("Signature")}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs text-muted-foreground" title={tl(meta.description)}>
          {meta.metaphor ?? tl(meta.description)}
        </p>
        <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
          <best.Icon className="size-3.5" aria-hidden />
          {best.en}
        </p>
      </div>
    </Button>
  );
}
