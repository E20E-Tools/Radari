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

/** Side Drawer: full-height panel from the inline-end edge; the radar stays visible. */
export function DrawerLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="relative border-b border-border bg-card px-5 pb-3 pt-5">
        <span
          aria-hidden="true"
          className="absolute inset-y-0 start-0 w-1.5"
          style={{ backgroundColor: m.ringColor }}
        />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <DetailTitle m={m} className="text-xl font-semibold text-card-foreground" />
            <DetailDescription m={m} className="sr-only" />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Chip>{m.quadrantLabel}</Chip>
              <RingChip m={m} />
              <Chip>{m.statusLabel}</Chip>
              <SiteBadge m={m} />
            </div>
          </div>
          <CloseButton m={m} />
        </div>
      </header>
      <DetailModals m={m} />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        <QuickBody m={m} onClose={onClose} />
      </div>
    </div>
  );
}
