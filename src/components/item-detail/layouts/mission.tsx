import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import {
  Chip,
  CloseButton,
  DetailDescription,
  DetailModals,
  DetailTitle,
  RingChip,
  SiteBadge,
  type LayoutProps,
} from "../parts";
import { QuickBody } from "../quick-parts";
import type { ItemDetailModel } from "../use-item-detail-model";

/** Radial gauge: four rings (adopt inside → hold outside), current ring highlighted. */
function RingGauge({ m }: { m: ItemDetailModel }) {
  const radii = [22, 38, 54, 70];
  return (
    <figure className="flex flex-col items-center">
      <svg
        viewBox="-80 -80 160 160"
        className="size-36"
        role="img"
        aria-label={`Ring: ${m.ringLabel(m.current.ring)}`}
      >
        {RINGS.map((r, i) => {
          const on = r === m.current.ring;
          return (
            <circle
              key={r}
              r={radii[i]}
              fill="none"
              stroke={RING_COLOR_VAR[r]}
              strokeWidth={on ? 9 : 3}
              strokeOpacity={on ? 1 : 0.3}
              strokeDasharray={on ? undefined : "2 4"}
            />
          );
        })}
        <circle r="4" fill="var(--color-primary)" />
      </svg>
      <figcaption
        className="mt-1 flex gap-2 text-[10px] font-mono uppercase tracking-wider"
        dir="ltr"
      >
        {RINGS.map((r) => (
          <span
            key={r}
            className={r === m.current.ring ? "font-bold text-foreground" : "text-muted-foreground"}
          >
            {m.ringLabel(r)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Mission Control: dark HUD dashboard with a radial ring gauge. */
export function MissionLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background text-foreground">
      <header className="flex items-start justify-between gap-3 border-b border-primary/30 px-5 py-4">
        <div className="min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-primary">
            {m.tx("Technology telemetry")}
          </p>
          <DetailTitle m={m} className="mt-1 font-mono text-2xl font-bold" />
          <DetailDescription m={m} className="sr-only" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip>{m.quadrantLabel}</Chip>
            <RingChip m={m} />
            <Chip>{m.statusLabel}</Chip>
            <SiteBadge m={m} />
          </div>
        </div>
        <CloseButton m={m} />
      </header>
      <DetailModals m={m} />
      <div className="grid gap-4 p-5 md:grid-cols-[auto_minmax(0,1fr)]">
        <div className="hidden md:block">
          <RingGauge m={m} />
        </div>
        <QuickBody m={m} onClose={onClose} variant="hud" steps />
      </div>
    </div>
  );
}
