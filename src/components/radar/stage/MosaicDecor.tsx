import { VB } from "@/lib/radar-geometry";
import { useRadarStage, type StageDecorProps } from "./stage-context";

const f = (n: number) => n.toFixed(2);
/** Quarter-rosette corner ornament (manuscript frame), drawn for the top-left corner. */
const CORNER = (() => {
  const R = 22;
  const parts: string[] = [];
  for (let k = 0; k <= 8; k++) {
    const a = (k * 11.25 * Math.PI) / 180;
    const r = k % 2 ? R * 0.62 : R;
    parts.push(`${k ? "L" : "M"}${f(Math.cos(a) * r)},${f(Math.sin(a) * r)}`);
  }
  return `${parts.join(" ")} M${R + 6},0 A${R + 6},${R + 6} 0 0 1 0,${R + 6} M${R * 0.36},0 A${R * 0.36},${R * 0.36} 0 0 1 0,${R * 0.36}`;
})();

/** Vision Mosaic: gold corner ornaments framing the radar like an illuminated page (back, wide only). */
export function MosaicDecor({ layer }: StageDecorProps) {
  const stage = useRadarStage();
  if (layer !== "back" || !stage?.wide) return null;
  const x0 = VB.x + 4;
  const y0 = VB.y + 4;
  const x1 = VB.x + VB.w - 4;
  const y1 = VB.y + VB.h - 4;
  const corners: [number, number, number][] = [
    [x0, y0, 0],
    [x1, y0, 90],
    [x1, y1, 180],
    [x0, y1, 270],
  ];
  return (
    <svg
      viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}
      className="radar-stage-decor sig-svg vm-corners"
      aria-hidden="true"
    >
      {corners.map(([x, y, r]) => (
        <path
          key={r}
          d={CORNER}
          transform={`translate(${x} ${y}) rotate(${r})`}
          fill="none"
          stroke="var(--vm-gold)"
          strokeWidth={0.7}
          strokeOpacity={0.6}
        />
      ))}
    </svg>
  );
}
