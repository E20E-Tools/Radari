import { useId } from "react";
import { Check } from "lucide-react";
import { RADAR_STYLES, SITE_RADAR_STYLES, type RadarStyleId } from "@/lib/radar-style";
import type { RingId } from "@/lib/radar-types";
import { VB, type PlottedBlip } from "@/lib/radar-geometry";
import { RADAR_STYLE_RENDERERS } from "./styles";
import { useUiText } from "@/lib/i18n";

const PREVIEW_CATS = ["a", "b", "c", "d"].map((id) => ({ id, name: id }));
const PREVIEW_POINTS: [number, number, RingId][] = [
  [40, -30, "adopt"],
  [-60, -70, "trial"],
  [110, 90, "assess"],
  [-150, 60, "hold"],
  [60, -150, "trial"],
  [-30, 190, "hold"],
];
const PREVIEW_BLIPS = PREVIEW_POINTS.map(([x, y, ring], i) => ({
  x,
  y,
  index: i + 1,
  item: { id: `p${i}`, ring, quadrant: x > 0 ? (y < 0 ? "b" : "c") : y < 0 ? "a" : "d" },
})) as unknown as PlottedBlip[];

/** Small live SVG preview of a style, drawn by the same renderers as the radar. */
export function RadarStylePreview({ id }: { id: RadarStyleId }) {
  const uid = `pv${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const S = RADAR_STYLE_RENDERERS[id];
  return (
    <svg
      viewBox={`${VB.x + 40} ${VB.y} ${VB.w - 80} ${VB.h}`}
      className="h-24 w-full"
      aria-hidden="true"
    >
      <defs>
        <S.Defs uid={uid} />
      </defs>
      <S.Background uid={uid} categories={PREVIEW_CATS} blips={PREVIEW_BLIPS} />
      <S.Overlay uid={uid} categories={PREVIEW_CATS} blips={PREVIEW_BLIPS} />
      {PREVIEW_BLIPS.map((b) => (
        <g key={b.item.id} transform={`translate(${b.x},${b.y})`}>
          <S.Blip uid={uid} ring={b.item.ring} r={12} active={false} />
        </g>
      ))}
    </svg>
  );
}

/** Cards for the five radar styles plus an optional "Use site default" card. */
export function RadarStylePicker({
  value,
  onChange,
  allowSite,
  siteDefault,
  themeDefault,
  label,
}: {
  value: RadarStyleId | "site";
  onChange: (v: RadarStyleId | "site") => void;
  allowSite?: boolean;
  siteDefault?: RadarStyleId;
  /** Style paired with the active Signature theme; replaces the site default when "site". */
  themeDefault?: RadarStyleId | null;
  label: string;
}) {
  const { tx } = useUiText();
  const tl = (s: string | undefined) => (s ? tx(s as never) : "");
  // Signature styles are personal only: the public site settings accept the original five.
  const styles = allowSite ? RADAR_STYLES : SITE_RADAR_STYLES;
  const fallback = themeDefault ?? siteDefault;
  const card = (selected: boolean) =>
    `relative flex flex-col overflow-hidden rounded-lg border text-start transition-colors ${selected ? "border-primary ring-2 ring-primary/40" : "border-border hover:border-primary/60"}`;
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {allowSite && (
        <button
          type="button"
          role="radio"
          aria-checked={value === "site"}
          onClick={() => onChange("site")}
          className={card(value === "site")}
        >
          <div className="flex h-24 items-center justify-center bg-muted/40 text-xs text-muted-foreground">
            {fallback
              ? `${themeDefault ? tx("Theme default") : tx("Site default")}: ${tl(RADAR_STYLES.find((s) => s.id === fallback)?.name)}`
              : tx("Site default")}
          </div>
          <div className="bg-card p-2 text-sm font-semibold text-foreground">
            {themeDefault ? tx("Use theme default") : tx("Use site default")}
          </div>
          {value === "site" && <Check className="absolute end-2 top-2 size-4 text-primary" />}
        </button>
      )}
      {styles.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={value === m.id}
          onClick={() => onChange(m.id)}
          className={card(value === m.id)}
        >
          <div className="bg-background">
            <RadarStylePreview id={m.id} />
          </div>
          <div className="bg-card p-2">
            <div className="text-sm font-semibold text-foreground">{tl(m.name)}</div>
            <p className="text-xs text-muted-foreground">{tl(m.description)}</p>
          </div>
          {value === m.id && <Check className="absolute end-2 top-2 size-4 text-primary" />}
        </button>
      ))}
    </div>
  );
}
