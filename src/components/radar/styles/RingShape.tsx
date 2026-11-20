import type { RingId } from "@/lib/radar-types";
import { RING_SHAPE } from "./geometry";

export function RingShape({
  ring,
  r,
  ...rest
}: { ring: RingId; r: number } & React.SVGProps<SVGElement>) {
  const props = rest as Record<string, unknown>;
  switch (RING_SHAPE[ring]) {
    case "diamond": {
      const s = r * 1.3;
      return <polygon points={`0,${-s} ${s},0 0,${s} ${-s},0`} {...props} />;
    }
    case "triangle": {
      const s = r * 1.45;
      return (
        <polygon points={`0,${-s} ${s * 0.95},${s * 0.68} ${-s * 0.95},${s * 0.68}`} {...props} />
      );
    }
    case "square": {
      const s = r * 0.92;
      return <rect x={-s} y={-s} width={s * 2} height={s * 2} {...props} />;
    }
    default:
      return <circle r={r} {...props} />;
  }
}
