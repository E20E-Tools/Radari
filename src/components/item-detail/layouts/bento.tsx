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

/** Bento Grid: tiles of different sizes; one column on mobile. */
export function BentoLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
      <DetailModals m={m} />
      <div className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-border bg-background/50 p-4">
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
      <QuickBody m={m} onClose={onClose} variant="bento" />
    </div>
  );
}
