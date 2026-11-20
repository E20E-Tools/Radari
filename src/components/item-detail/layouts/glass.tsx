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

/** Glass Spotlight: frosted sheet with a ring-gradient hero header. */
export function GlassLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div
        className="relative px-6 pb-6 pt-6"
        style={{
          background: `linear-gradient(135deg, color-mix(in oklab, ${m.ringColor} 55%, transparent), color-mix(in oklab, ${m.ringColor} 10%, transparent))`,
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <Chip>{m.quadrantLabel}</Chip>
            <RingChip m={m} />
            <Chip>{m.statusLabel}</Chip>
            <SiteBadge m={m} />
          </div>
          <CloseButton m={m} className="bg-background/40 backdrop-blur" />
        </div>
        <DetailTitle
          m={m}
          className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
        />
        <DetailDescription m={m} className="sr-only" />
      </div>
      <div className="p-5">
        <QuickBody m={m} onClose={onClose} variant="glass" />
        <DetailModals m={m} />
      </div>
    </div>
  );
}
