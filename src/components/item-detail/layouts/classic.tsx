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

/** Classic Card: centred card with a header band tinted by the ring colour. */
export function ClassicLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div
        className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border px-6 pb-4 pt-5 backdrop-blur"
        style={{ background: `color-mix(in oklab, ${m.ringColor} 14%, var(--card))` }}
      >
        <div className="min-w-0">
          <DetailTitle m={m} className="text-2xl font-semibold text-card-foreground" />
          <DetailDescription m={m} className="sr-only" />
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Chip>{m.quadrantLabel}</Chip>
            <RingChip m={m} />
            <Chip>{m.statusLabel}</Chip>
            <SiteBadge m={m} />
          </div>
        </div>
        <CloseButton m={m} />
      </div>
      <div className="p-6">
        <QuickBody m={m} onClose={onClose} />
        <DetailModals m={m} />
      </div>
    </div>
  );
}
