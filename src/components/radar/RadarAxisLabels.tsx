import { Link } from "@tanstack/react-router";
import { useI18n, ringKey } from "@/lib/i18n";
import { RINGS, type Category, type RingId } from "@/lib/radar-types";
import { R_MAX, RING_OUTER, sectorStart, type PlottedBlip } from "@/lib/radar-geometry";
import type { RADAR_STYLE_RENDERERS } from "@/components/radar/styles";
import { labelStyle } from "@/components/radar/styles/geometry";

type Renderer = (typeof RADAR_STYLE_RENDERERS)[keyof typeof RADAR_STYLE_RENDERERS];

/** Ring names and counts on the radar's vertical axis; markup unchanged from RadarChart. */
export function RadarRingLabels({
  blips,
  activeRing,
  onSelectRing,
  ringLabelClass,
  k = 1,
}: {
  blips: PlottedBlip[];
  activeRing: RingId | null;
  onSelectRing: ((ring: RingId) => void) | undefined;
  ringLabelClass: Renderer["ringLabelClass"];
  /** Text size factor on narrow radars; 1 = normal size. */
  k?: number;
}) {
  const { t } = useI18n();
  return (
    <>
      {RINGS.map((ring, i) => {
        const inner = i === 0 ? 0 : (RING_OUTER[i - 1] ?? 0);
        const mid = (inner + (RING_OUTER[i] ?? R_MAX)) / 2;
        const label = t(ringKey(ring));
        const isActive = activeRing === ring;
        const text = (
          <text
            x={0}
            y={-mid + 4}
            textAnchor="middle"
            className={`text-[11px] font-semibold transition-opacity ${ringLabelClass}`}
            fill="var(--color-foreground)"
            style={
              onSelectRing
                ? {
                    cursor: "pointer",
                    textDecoration: isActive ? "underline" : undefined,
                    textUnderlineOffset: 3,
                    ...labelStyle(11, k, false),
                  }
                : labelStyle(11, k, false)
            }
          >
            {onSelectRing ? <title>{label}</title> : null}
            {label} ({blips.filter((b) => b.item.ring === ring).length})
          </text>
        );
        return onSelectRing ? (
          <g
            key={ring}
            className="cursor-pointer"
            role="button"
            tabIndex={0}
            aria-label={`${label} (${blips.filter((b) => b.item.ring === ring).length})`}
            aria-pressed={isActive}
            onClick={() => onSelectRing(ring)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelectRing(ring);
              }
            }}
          >
            {text}
          </g>
        ) : (
          <text
            key={ring}
            x={0}
            y={-mid + 4}
            textAnchor="middle"
            className={`text-[11px] font-semibold ${ringLabelClass}`}
            style={labelStyle(11, k, false)}
            fill="var(--color-foreground)"
          >
            {label}
          </text>
        );
      })}
    </>
  );
}

/** Quadrant names around the radar; markup unchanged from RadarChart. */
export function RadarQuadrantLabels({
  uid,
  categories,
  QuadrantLabel,
  catLabel,
  activeQuadrant,
  interactiveSections,
  onSelectQuadrant,
  k = 1,
}: {
  uid: string;
  categories: Category[];
  QuadrantLabel: Renderer["QuadrantLabel"];
  catLabel: (id: string) => string;
  activeQuadrant: string | null;
  interactiveSections: boolean;
  onSelectQuadrant: ((quadrantId: string) => void) | undefined;
  k?: number;
}) {
  const n = Math.max(1, categories.length);
  return (
    <>
      {categories.map((c, i) => {
        const mid = ((sectorStart(i, n) + 180 / n) * Math.PI) / 180;
        const x = Math.cos(mid) * 252;
        const y = Math.sin(mid) * 252 + 4;
        const text = (
          <QuadrantLabel
            key={c.id}
            uid={uid}
            index={i}
            x={x}
            y={y}
            angle={mid}
            anchor={Math.abs(x) < 40 ? "middle" : x > 0 ? "start" : "end"}
            label={catLabel(c.id)}
            active={activeQuadrant === c.id}
            k={k}
          />
        );
        if (interactiveSections && onSelectQuadrant) {
          return (
            <g
              key={c.id}
              className="cursor-pointer"
              role="button"
              tabIndex={0}
              aria-label={catLabel(c.id)}
              aria-pressed={activeQuadrant === c.id}
              onClick={() => onSelectQuadrant(c.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectQuadrant(c.id);
                }
              }}
            >
              {text}
            </g>
          );
        }
        return interactiveSections ? (
          <Link
            key={c.id}
            to="/sections/$sectionId"
            params={{ sectionId: c.id }}
            className="cursor-pointer hover:underline"
          >
            {text}
          </Link>
        ) : (
          text
        );
      })}
    </>
  );
}
