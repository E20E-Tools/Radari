import type { ReactNode } from "react";
import { VB, type PlottedBlip } from "@/lib/radar-geometry";
import { useI18n } from "@/lib/i18n";
import { ringJourney } from "@/lib/radar-momentum";
import { AnimatedNumber } from "./AnimatedNumber";
import { useRadarStage, type StageData, type StageDecorProps } from "./stage-context";

type Counts = StageData["counts"];

/** Chronometer sub-dial: a hand pointing at the share of the total. */
function SubDial({ value, total }: { value: number; total: number }) {
  const deg = total > 0 ? Math.min(1, value / total) * 360 : 0;
  return (
    <svg viewBox="-12 -12 24 24" className="ch-subdial" aria-hidden="true">
      <circle r={10.5} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={0.8} />
      {Array.from({ length: 12 }, (_, k) => (
        <line
          key={k}
          x1={0}
          y1={-10.5}
          x2={0}
          y2={k % 3 ? -9.3 : -8.4}
          stroke="currentColor"
          strokeOpacity={0.6}
          strokeWidth={0.6}
          transform={`rotate(${k * 30})`}
        />
      ))}
      <line
        x1={0}
        y1={1.8}
        x2={0}
        y2={-8}
        stroke="var(--ch-hand)"
        strokeWidth={1.1}
        strokeLinecap="round"
        transform={`rotate(${deg.toFixed(1)})`}
        className="ch-subdial-hand"
      />
      <circle r={1.4} fill="var(--ch-hand)" />
    </svg>
  );
}

/** Time-rail: New / Moved in / Moved out counts from the existing change markers. */
function TimeRail({ counts, total, inline }: { counts: Counts; total: number; inline?: boolean }) {
  const stage = useRadarStage();
  const rows: { k: string; v: number; tone: string }[] = [
    { k: "New", v: counts.new ?? 0, tone: "var(--ch-hand)" },
    { k: "Moved in", v: counts["moved-in"] ?? 0, tone: "var(--ch-in)" },
    { k: "Moved out", v: counts["moved-out"] ?? 0, tone: "var(--ch-out)" },
  ];
  return (
    <div
      className={`radar-stage-decor ch-rail${inline ? " ch-rail-inline" : ""}`}
      aria-hidden="true"
    >
      <span className="ch-rail-title">{"Time-rail"}</span>
      {rows.map((r) => (
        <span key={r.k} className="ch-rail-row" style={{ color: r.tone }}>
          <SubDial value={r.v} total={total} />
          <span className="ch-rail-v">
            <AnimatedNumber value={r.v} motion={stage?.motion ?? false} />
          </span>
          <span className="ch-rail-k">{r.k}</span>
        </span>
      ))}
    </div>
  );
}

/** Hover strip below the blip: the ring journey from history already in the browser. */
function JourneyStrip({ hover }: { hover: PlottedBlip }) {
  const { t } = useI18n();
  const steps = ringJourney(hover.item).map((s, i, all) => ({
    text: `${t(`ring.${s.ring}` as never)}${s.date && i < all.length - 1 ? ` ’${s.date.slice(2, 4)}` : ""}`,
    current: i === all.length - 1,
  }));
  const shown = steps;
  const CW = 4.3;
  const PAD = 4;
  const SEP = 9;
  const widths = shown.map((s) => s.text.length * CW + PAD * 2);
  const total = widths.reduce((a, b) => a + b, 0) + SEP * (shown.length - 1);
  const x0 = Math.max(VB.x + 4, Math.min(VB.x + VB.w - 4 - total, hover.x - total / 2));
  const y = Math.min(VB.y + VB.h - 14, hover.y + 13);
  let x = x0;
  return (
    <g className="ch-journey" key={hover.item.id}>
      <rect
        x={x0 - 3}
        y={y - 1}
        width={total + 6}
        height={12}
        rx={6}
        fill="var(--color-popover)"
        stroke="var(--ch-hand)"
        strokeOpacity={0.7}
        strokeWidth={0.6}
      />
      {shown.map((s, i) => {
        const w = widths[i]!;
        const cx = x + w / 2;
        x += w + SEP;
        return (
          <g key={i}>
            {s.current && (
              <rect
                x={cx - w / 2}
                y={y + 0.8}
                width={w}
                height={8.4}
                rx={4.2}
                fill="var(--ch-hand)"
                fillOpacity={0.25}
              />
            )}
            <text
              x={cx}
              y={y + 7.6}
              textAnchor="middle"
              fontSize={7.2}
              fontWeight={s.current ? 700 : 500}
              fill="var(--color-popover-foreground)"
            >
              {s.text}
            </text>
            {i < shown.length - 1 && (
              <text
                x={cx + w / 2 + SEP / 2}
                y={y + 7.6}
                textAnchor="middle"
                fontSize={7}
                fill="var(--ch-hand)"
              >
                {"›"}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Chronos: hover journey strip (front) and the time-rail in the free corner on wide stages. */
export function ChronosDecor({ layer, counts, hover, blips }: StageDecorProps) {
  const stage = useRadarStage();
  if (layer !== "front") return null;
  return (
    <>
      {hover && (
        <svg
          viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`}
          className="radar-stage-decor sig-svg"
          aria-hidden="true"
        >
          <JourneyStrip hover={hover} />
        </svg>
      )}
      {stage?.wide && <TimeRail counts={counts} total={blips.length} />}
    </>
  );
}

/** Narrow stages: the time-rail moves below the radar so it never covers labels. */
export function ChronosOuter({ data, children }: { data: StageData | null; children: ReactNode }) {
  const stage = useRadarStage();
  return (
    <>
      {children}
      {!stage?.wide && data && <TimeRail counts={data.counts} total={data.blips.length} inline />}
    </>
  );
}
