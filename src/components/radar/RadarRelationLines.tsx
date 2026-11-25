import { useI18n } from "@/lib/i18n";
import { RING_COLOR_VAR } from "@/lib/radar-types";
import type { PlottedBlip } from "@/lib/radar-geometry";
import { RELATION_DASH, RELATION_LABEL, relationPath, type linksFor } from "@/lib/radar-relations";

/** Labelled lines from the hovered technology to its related ones; markup unchanged from RadarChart. */
export function RadarRelationLines({
  uid,
  hover,
  hoverLinks,
  blips,
  repel,
  textK = 1,
}: {
  uid: string;
  hover: PlottedBlip;
  hoverLinks: ReturnType<typeof linksFor>;
  blips: PlottedBlip[];
  repel: Map<string, { dx: number; dy: number }> | null;
  /** Text size factor from RadarChart so labels stay readable on narrow radars. */
  textK?: number;
}) {
  const { tx } = useI18n();
  return (
    <g className="radar-relations pointer-events-none print:hidden" aria-hidden="true">
      {hoverLinks.map((l) => {
        const other = blips.find((x) => x.item.id === l.other);
        if (!other) return null;
        const at = (b: PlottedBlip) => {
          const p = repel?.get(b.item.id);
          return { x: b.x + (p?.dx ?? 0), y: b.y + (p?.dy ?? 0) };
        };
        const from = at(hover);
        const to = at(other);
        const { d, mid } = relationPath(from, to, l.lane);
        const color = RING_COLOR_VAR[hover.item.ring];
        const arrow = `url(#${uid}-rel-${hover.item.ring})`;
        return (
          <g key={`${l.source}:${l.target}:${l.type}`}>
            <path
              d={d}
              fill="none"
              stroke="var(--color-background)"
              strokeWidth={4}
              strokeOpacity={0.7}
              strokeLinecap="round"
            />
            <path
              d={d}
              fill="none"
              stroke={color}
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeDasharray={RELATION_DASH[l.type]}
              markerEnd={l.direction === "out" ? arrow : undefined}
              markerStart={l.direction === "in" ? arrow : undefined}
            />
            <circle
              cx={to.x}
              cy={to.y}
              r={11}
              fill="none"
              stroke={color}
              strokeWidth={1.4}
              strokeOpacity={0.8}
            />
            <text
              x={mid.x}
              y={mid.y}
              textAnchor="middle"
              dominantBaseline="central"
              paintOrder="stroke"
              stroke="var(--color-background)"
              strokeWidth={3 * textK}
              strokeLinejoin="round"
              fontSize={7 * textK}
              className="font-semibold"
              fill="var(--color-foreground)"
            >
              {tx(RELATION_LABEL[l.type][l.direction])}
            </text>
          </g>
        );
      })}
    </g>
  );
}
