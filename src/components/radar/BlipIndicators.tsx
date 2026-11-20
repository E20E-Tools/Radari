import type { IndicatorKind } from "@/lib/radar-indicators";

const SHIELD = (s: number) =>
  `M0,${-s} L${s * 0.85},${-s * 0.6} V${s * 0.05} C${s * 0.85},${s * 0.6} ${s * 0.35},${s * 0.9} 0,${s} C${-s * 0.35},${s * 0.9} ${-s * 0.85},${s * 0.6} ${-s * 0.85},${s * 0.05} V${-s * 0.6} Z`;

/**
 * Small markers around a blip (local coordinates, blip centred at 0,0). They sit
 * outside the number and scale with the blip radius `r`. `angle` is the blip's
 * polar angle so moved-in/out arcs face the right way.
 */
export function BlipIndicatorMarks({
  kinds,
  r,
  angle,
  ringColor,
}: {
  kinds: IndicatorKind[];
  r: number;
  angle: number;
  ringColor: string;
}) {
  if (kinds.length === 0) return null;
  const k = r / 7;
  const has = (x: IndicatorKind) => kinds.includes(x);
  const arc = (center: number) => {
    const rr = r + 3.2 * k;
    const a0 = center - 0.75;
    const a1 = center + 0.75;
    return `M${Math.cos(a0) * rr},${Math.sin(a0) * rr} A${rr},${rr} 0 0 1 ${Math.cos(a1) * rr},${Math.sin(a1) * rr}`;
  };
  const chevron = (center: number, inward: boolean) => {
    const base = r + 6.2 * k;
    const tip = inward ? base - 2.6 * k : base + 2.6 * k;
    const wing = 2.4 * k;
    const cx = Math.cos(center);
    const cy = Math.sin(center);
    const px = -cy;
    const py = cx;
    const bx = inward ? base : base - 0.0;
    return `M${cx * bx + px * wing},${cy * bx + py * wing} L${cx * tip},${cy * tip} L${cx * bx - px * wing},${cy * bx - py * wing}`;
  };
  const outer = angle;
  const inner = angle + Math.PI;
  return (
    <g
      aria-hidden="true"
      className="pointer-events-none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {has("new") && (
        <circle
          r={r + 3.4 * k}
          fill="none"
          stroke={ringColor}
          strokeWidth={1.1 * k}
          className="radar-ind-new"
        />
      )}
      {has("moved-in") && (
        <>
          <path d={arc(outer)} fill="none" stroke="var(--color-foreground)" strokeWidth={1.3 * k} />
          <path
            d={chevron(outer, true)}
            fill="none"
            stroke="var(--color-foreground)"
            strokeWidth={1.1 * k}
          />
        </>
      )}
      {has("moved-out") && (
        <>
          <path d={arc(inner)} fill="none" stroke="var(--color-foreground)" strokeWidth={1.3 * k} />
          <path
            d={chevron(outer, false)}
            fill="none"
            stroke="var(--color-foreground)"
            strokeWidth={1.1 * k}
          />
        </>
      )}
      {(has("review-overdue") || has("review-soon")) && (
        <circle
          cx={r * 0.85}
          cy={-r * 0.85}
          r={2.3 * k}
          fill={has("review-overdue") ? "var(--color-warning)" : "var(--color-background)"}
          stroke="var(--color-warning)"
          strokeWidth={1.1 * k}
        />
      )}
      {(has("security-blocked") || has("security-pending")) && (
        <path
          transform={`translate(${-r * 0.9},${-r * 0.9})`}
          d={SHIELD(2.8 * k)}
          fill={has("security-blocked") ? "var(--color-destructive)" : "var(--color-warning)"}
          stroke="var(--color-background)"
          strokeWidth={0.6 * k}
        />
      )}
      {has("licence-review") && (
        <path
          transform={`translate(${r * 0.9},${r * 0.9})`}
          d={`M0,${-2.6 * k} L${2.6 * k},0 L0,${2.6 * k} L${-2.6 * k},0 Z`}
          fill="var(--color-attention)"
          stroke="var(--color-background)"
          strokeWidth={0.6 * k}
        />
      )}
    </g>
  );
}

/** Tiny standalone icon for the legend. */
export function IndicatorIcon({ kind }: { kind: IndicatorKind }) {
  return (
    <svg viewBox="-15 -15 30 30" className="size-5 shrink-0" aria-hidden="true">
      <circle r={7} fill="var(--color-muted-foreground)" opacity={0.35} />
      <g
        transform={
          kind.startsWith("review")
            ? "translate(-4,4)"
            : kind.startsWith("security")
              ? "translate(4,4)"
              : kind === "licence-review"
                ? "translate(-4,-4)"
                : undefined
        }
      >
        <BlipIndicatorMarks
          kinds={[kind]}
          r={5}
          angle={-Math.PI / 4}
          ringColor="var(--color-primary)"
        />
      </g>
    </svg>
  );
}
