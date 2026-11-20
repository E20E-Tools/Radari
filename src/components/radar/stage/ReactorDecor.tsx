import type { ReactNode } from "react";
import type { PlottedBlip } from "@/lib/radar-geometry";
import { coreOutput } from "@/lib/radar-energy";
import { AnimatedNumber } from "./AnimatedNumber";
import { useRadarStage, type StageData, type StageDecorProps } from "./stage-context";

const ARC = 2 * Math.PI * 26 * 0.75; // 270° gauge track length

/** "Core output" gauge: total technologies and the Adopt + Trial share. */
function Gauge({ blips, inline }: { blips: PlottedBlip[]; inline?: boolean }) {
  const stage = useRadarStage();
  const pct = coreOutput(blips);
  const motion = stage?.motion ?? false;
  return (
    <div
      className={`radar-stage-decor fx-gauge${inline ? " fx-gauge-inline" : ""}`}
      aria-hidden="true"
    >
      <svg viewBox="-32 -32 64 64" className="fx-gauge-dial">
        <g transform="rotate(135)">
          <circle
            r={26}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.18}
            strokeWidth={4}
            strokeDasharray={`${ARC} 999`}
          />
          <circle
            r={26}
            fill="none"
            stroke="var(--fx-plasma)"
            strokeWidth={4}
            strokeLinecap="round"
            strokeDasharray={`${((ARC * pct) / 100).toFixed(1)} 999`}
            className="fx-gauge-value"
          />
        </g>
        <text y={4} textAnchor="middle" className="fx-gauge-total">
          {blips.length}
        </text>
      </svg>
      <span className="fx-gauge-text">
        <span className="fx-gauge-k">{"Core output"}</span>
        <span className="fx-gauge-v">
          <AnimatedNumber value={pct} motion={motion} />%
        </span>
        <span className="fx-gauge-u">{"Adopt + Trial"}</span>
      </span>
    </div>
  );
}

/** Wide stages: gauge in the chart's free bottom corner. */
export function ReactorDecor({ layer, blips }: StageDecorProps) {
  const stage = useRadarStage();
  if (layer !== "front" || !stage?.wide) return null;
  return <Gauge blips={blips} />;
}

/** Narrow stages: gauge below the radar. */
export function ReactorOuter({ data, children }: { data: StageData | null; children: ReactNode }) {
  const stage = useRadarStage();
  return (
    <>
      {children}
      {!stage?.wide && data && <Gauge blips={data.blips} inline />}
    </>
  );
}
