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
      <figcaption className="mt-2 flex gap-2 text-xs" dir="ltr">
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

/** Mission Control: ring gauge beside the summary; follows the site theme like every layout. */
export function MissionLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-card text-card-foreground">
      <header
        className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border px-6 pb-4 pt-5 backdrop-blur"
        style={{ background: `color-mix(in oklab, ${m.ringColor} 12%, var(--card))` }}
      >
        <div className="min-w-0">
          <DetailTitle m={m} className="font-display text-2xl font-semibold" />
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
      <div className="grid gap-6 p-6 md:grid-cols-[auto_minmax(0,1fr)]">
        <div className="hidden md:block">
          <RingGauge m={m} />
        </div>
        <QuickBody m={m} onClose={onClose} steps={false} />
      </div>
    </div>
  );
}
