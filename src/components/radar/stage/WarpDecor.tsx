import type { ReactNode } from "react";
import { AnimatedNumber } from "./AnimatedNumber";
import { useRadarStage, type StageData, type StageDecorProps } from "./stage-context";

/** "Velocity" readout: technologies that recently moved inward (existing indicator). */
function Velocity({ value, inline }: { value: number; inline?: boolean }) {
  const stage = useRadarStage();
  return (
    <div
      className={`radar-stage-decor warp-velocity${inline ? " warp-velocity-inline" : ""}`}
      aria-hidden="true"
    >
      <span className="warp-velocity-label">{"Velocity"}</span>
      <span className="warp-velocity-value">
        <AnimatedNumber value={value} motion={stage?.motion ?? false} />
      </span>
      <span className="warp-velocity-unit">{"moved inward"}</span>
    </div>
  );
}

/** Wide stages: the readout sits in the chart's free bottom corner. */
export function WarpDecor({ layer, counts }: StageDecorProps) {
  const stage = useRadarStage();
  if (layer !== "front" || !stage?.wide) return null;
  return <Velocity value={counts["moved-in"] ?? 0} />;
}

/** Narrow stages: the readout moves below the radar so it never covers labels. */
export function WarpOuter({ data, children }: { data: StageData | null; children: ReactNode }) {
  const stage = useRadarStage();
  return (
    <>
      {children}
      {!stage?.wide && <Velocity value={data?.counts["moved-in"] ?? 0} inline />}
    </>
  );
}
