import { useEffect, useState, type ReactNode } from "react";
import { R_MAX, VB } from "@/lib/radar-geometry";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";
import { ringCounts } from "@/lib/radar-motion";
import { AnimatedNumber } from "./AnimatedNumber";
import { useRadarStage, type StageData, type StageDecorProps } from "./stage-context";

const DEGREES = Array.from({ length: 36 }, (_, i) => i * 10);
const A = 106; // octagon half-side (flat sides face the cardinal directions)
const B = 256; // octagon apothem
const STUB = 30;

function octagonEdges() {
  // Flat cardinal sides plus short stubs from each diagonal vertex, leaving the
  // diagonal mid-sections open for the quadrant labels.
  const v: [number, number][] = [
    [A, -B],
    [B, -A],
    [B, A],
    [A, B],
    [-A, B],
    [-B, A],
    [-B, -A],
    [-A, -B],
  ];
  const segs: string[] = [];
  for (let i = 0; i < 8; i++) {
    const p = v[i]!;
    const q = v[(i + 1) % 8]!;
    const diagonal = i % 2 === 0;
    if (!diagonal) {
      segs.push(`M${p[0]},${p[1]} L${q[0]},${q[1]}`);
      continue;
    }
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const ux = (q[0] - p[0]) / len;
    const uy = (q[1] - p[1]) / len;
    segs.push(`M${p[0]},${p[1]} L${p[0] + ux * STUB},${p[1] + uy * STUB}`);
    segs.push(`M${q[0]},${q[1]} L${q[0] - ux * STUB},${q[1] - uy * STUB}`);
  }
  return segs.join(" ");
}
const OCTAGON = octagonEdges();

function corner(x: number, y: number, sx: number, sy: number) {
  return `M${x},${y + sy * 18} V${y} H${x + sx * 18}`;
}

/** Mission Control decor inside the chart box: rotating bezel (back), frame + target lock (front). */
export function MissionDecor({ layer, hover }: StageDecorProps) {
  const stage = useRadarStage();
  const viewBox = `${VB.x} ${VB.y} ${VB.w} ${VB.h}`;
  if (layer === "back") {
    return (
      <svg viewBox={viewBox} className="radar-stage-decor mission-svg" aria-hidden="true">
        <g className="mission-bezel">
          <circle
            r={R_MAX + 5}
            fill="none"
            stroke="var(--color-primary)"
            strokeOpacity={0.35}
            strokeWidth={0.8}
          />
          {DEGREES.map((d) => (
            <text
              key={d}
              transform={`rotate(${d}) translate(0 ${-(R_MAX + 9)})`}
              textAnchor="middle"
              className="mission-bezel-num"
            >
              {d}
            </text>
          ))}
        </g>
      </svg>
    );
  }
  const x0 = VB.x + 4;
  const y0 = VB.y + 4;
  const x1 = VB.x + VB.w - 4;
  const y1 = VB.y + VB.h - 4;
  let leader: string | null = null;
  if (hover) {
    if (stage?.wide) {
      const edge = hover.x < 0 ? VB.x : VB.x + VB.w;
      leader = `M${hover.x + (hover.x < 0 ? -12 : 12)},${hover.y} H${edge}`;
    } else {
      leader = `M${hover.x},${hover.y + 12} V${VB.y + VB.h}`;
    }
  }
  return (
    <svg viewBox={viewBox} className="radar-stage-decor mission-svg" aria-hidden="true">
      <path
        d={OCTAGON}
        fill="none"
        stroke="var(--color-primary)"
        strokeOpacity={0.55}
        strokeWidth={1.2}
      />
      <g fill="none" stroke="var(--ring-assess)" strokeWidth={1.6} strokeOpacity={0.9}>
        <path d={corner(x0, y0, 1, 1)} />
        <path d={corner(x1, y0, -1, 1)} />
        <path d={corner(x0, y1, 1, -1)} />
        <path d={corner(x1, y1, -1, -1)} />
      </g>
      {hover && (
        <g key={hover.item.id}>
          {leader && <path d={leader} className="mission-leader" />}
          <g transform={`translate(${hover.x} ${hover.y})`}>
            <g className="mission-lock">
              {[
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
              ].map(([sx, sy]) => (
                <path
                  key={`${sx}${sy}`}
                  d={`M${sx! * 14},${sy! * 7} V${sy! * 14} H${sx! * 7}`}
                  fill="none"
                  stroke="var(--ring-assess)"
                  strokeWidth={1.6}
                />
              ))}
            </g>
          </g>
        </g>
      )}
    </svg>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mission-panel">
      <div className="mission-panel-title">{title}</div>
      {children}
    </div>
  );
}

function LockLine({ data, motion }: { data: StageData; motion: boolean }) {
  const { t } = useI18n();
  const h = data.hover;
  const text = h
    ? `${h.item.name ?? ""} · ${t(`ring.${h.item.ring}` as never)} · ${t(`status.${h.item.status}` as never)}`
    : "";
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!motion) {
      setN(text.length);
      return;
    }
    setN(0);
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      setN(i);
      if (i >= text.length) clearInterval(id);
    }, 22);
    return () => clearInterval(id);
  }, [text, motion]);
  return (
    <div className="mission-panel mission-lock-panel">
      <div className="mission-panel-title">{"Target lock"}</div>
      {h ? (
        <div className="mission-type">
          {text.slice(0, n)}
          <span className="mission-caret">▌</span>
        </div>
      ) : (
        <div className="mission-scan">{"Scanning…"}</div>
      )}
    </div>
  );
}

/** Telemetry panels beside the radar (wide) or below it (narrow); all decorative. */
export function MissionOuter({ data, children }: { data: StageData | null; children: ReactNode }) {
  const stage = useRadarStage();
  const { t } = useI18n();
  const motion = stage?.motion ?? false;
  const wide = stage?.wide ?? false;
  const blips = data?.blips ?? [];
  const rc = ringCounts(blips);
  // Lock readout goes to the column physically nearest the hovered blip.
  const lockLeft = (data?.hover?.x ?? 0) < 0;
  const startIsLeft = true;
  const lockInStart = lockLeft === startIsLeft;
  const lock = data ? <LockLine data={data} motion={motion} /> : null;
  return (
    <div className="mission-layout">
      <div className="mission-grid">
        <div className="mission-core">{children}</div>
        <div className="mission-col mission-col-start" aria-hidden="true">
          <Panel title={"Rings"}>
            <ul className="mission-rings">
              {RINGS.map((r) => (
                <li key={r}>
                  <span className="mission-dot" style={{ background: RING_COLOR_VAR[r] }} />
                  <span className="mission-ring-name">{t(`ring.${r}` as never)}</span>
                  <span className="mission-num">
                    <AnimatedNumber value={rc[r]} motion={motion} />
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title={"Technologies"}>
            <div className="mission-big">
              <AnimatedNumber value={blips.length} motion={motion} />
            </div>
            <div className="mission-sub">
              {"New this quarter"}{" "}
              <span className="mission-num">
                <AnimatedNumber value={data?.counts.new ?? 0} motion={motion} />
              </span>
            </div>
          </Panel>
          {wide && lockInStart && lock}
        </div>
        <div className="mission-col mission-col-end" aria-hidden="true">
          <Panel title={"System status"}>
            <div className="mission-status">
              <span className="mission-dot mission-dot-live" />
              {"Live governance"}
            </div>
            <div className="mission-sub">
              {"Hold"}{" "}
              <span className="mission-num">
                <AnimatedNumber value={rc.hold} motion={motion} />
              </span>
            </div>
          </Panel>
          {wide && !lockInStart && lock}
        </div>
        {!wide && (
          <div className="mission-col-full" aria-hidden="true">
            {lock}
          </div>
        )}
      </div>
    </div>
  );
}
