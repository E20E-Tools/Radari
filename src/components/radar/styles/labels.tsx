import { fitLabel, labelRoom, labelStyle } from "./geometry";
import type { QuadrantLabelProps } from "./types";

export function DistrictLabel({ x, y, anchor, label, active, k = 1 }: QuadrantLabelProps) {
  const shown = fitLabel(label, labelRoom(x, anchor), 7.2 * k);
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      paintOrder="stroke"
      stroke="var(--color-background)"
      strokeWidth={3}
      strokeLinejoin="round"
      letterSpacing={"0.06em"}
      className={`text-[11px] font-semibold ${active ? "underline" : ""}`}
      style={labelStyle(11, k, active)}
      fill="var(--color-foreground)"
    >
      {shown !== label && <title>{label}</title>}
      {shown}
    </text>
  );
}

export function ConstellationLabel({ x, y, anchor, label, active, k = 1 }: QuadrantLabelProps) {
  const room = labelRoom(x, anchor) - 12 * k;
  // Spaced capitals when they fit; otherwise normal case so the full name stays readable.
  // Letter-spacing only for Latin script: spacing breaks Arabic letter joining.
  const caps = label.length * 8.6 * k <= room;
  const text = caps ? label.toUpperCase() : label;
  const shown = fitLabel(text, room, (caps ? 8.6 : 7.2) * k);
  return (
    <text
      x={x}
      y={y}
      textAnchor={anchor}
      paintOrder="stroke"
      stroke="var(--color-background)"
      strokeWidth={3}
      strokeLinejoin="round"
      letterSpacing={caps ? "0.2em" : undefined}
      className={`text-[10.5px] font-semibold ${active ? "underline" : ""}`}
      style={labelStyle(10.5, k, active)}
      fill="var(--color-foreground)"
    >
      {shown !== text && <title>{label}</title>}
      <tspan fill="var(--ring-adopt)" stroke="none">
        ✦{" "}
      </tspan>
      {shown}
    </text>
  );
}
