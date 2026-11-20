import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ItemEditModal } from "@/components/ItemEditModal";
import { RingMoveDialog } from "@/components/RingMoveDialog";
import { RING_COLOR_VAR } from "@/lib/radar-types";
import type { IndicatorTone, ItemDetailModel } from "./use-item-detail-model";

export interface LayoutProps {
  m: ItemDetailModel;
  onClose: () => void;
}

/** Section titles: sentence case, quiet weight (no tracked-out capitals). */
export const sectionHeading = "text-sm font-semibold text-foreground";

/** Screen-reader title (visible name) — every layout renders exactly one. */
export function DetailTitle({ m, className }: { m: ItemDetailModel; className: string }) {
  return (
    <DialogPrimitive.Title asChild>
      <h2 className={`break-words ${className}`}>{m.name}</h2>
    </DialogPrimitive.Title>
  );
}
export function DetailDescription({ m, className }: { m: ItemDetailModel; className?: string }) {
  return (
    <DialogPrimitive.Description asChild>
      <p className={className ?? "text-sm text-muted-foreground"}>
        {m.quadrantLabel} · {m.ringLabel(m.current.ring)} · {m.statusLabel}
      </p>
    </DialogPrimitive.Description>
  );
}
export function CloseButton({ m, className = "" }: { m: ItemDetailModel; className?: string }) {
  return (
    <DialogPrimitive.Close asChild>
      <Button
        variant="ghost"
        size="icon"
        aria-label={m.t("close")}
        className={`size-11 shrink-0 text-muted-foreground print:hidden ${className}`}
      >
        <X className="size-4" />
      </Button>
    </DialogPrimitive.Close>
  );
}

export function RingChip({ m }: { m: ItemDetailModel }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{
        backgroundColor: `color-mix(in oklab, ${m.ringColor} 20%, transparent)`,
        color: m.ringColor,
      }}
    >
      {m.ringLabel(m.current.ring)}
    </span>
  );
}

export function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full border border-border bg-background/60 px-2.5 py-1 text-xs font-medium text-foreground">
      {children}
    </span>
  );
}

export function SiteBadge({ m }: { m: ItemDetailModel }) {
  if (!m.badge) return null;
  return (
    <span className="inline-flex rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
      {m.badge}
    </span>
  );
}

const TONE_CLASS: Record<IndicatorTone, string> = {
  danger: "border-destructive/50 bg-destructive/10 text-destructive",
  warn: "border-warning/60 bg-warning/15 text-foreground",
  licence: "border-attention/60 bg-attention/15 text-foreground",
  info: "border-primary/40 bg-primary/10 text-primary",
};

/** Phase 2 indicators as readable text badges. */
export function IndicatorBadges({ m, className = "" }: { m: ItemDetailModel; className?: string }) {
  if (m.indicators.length === 0) return null;
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className}`} aria-label={m.tx("Indicators")}>
      {m.indicators.map((i) => (
        <li
          key={i.kind}
          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASS[i.tone]}`}
        >
          {m.tx(i.label)}
        </li>
      ))}
    </ul>
  );
}

/** Edit and ring-move dialogs; render once per layout. */
export function DetailModals({ m }: { m: ItemDetailModel }) {
  return (
    <>
      {m.editing && <ItemEditModal item={m.current} onClose={m.stopEdit} />}
      {m.moveRing && m.actions.move && (
        <RingMoveDialog
          key={`${m.current.id}:${m.moveRing}`}
          item={m.current}
          ring={m.moveRing}
          onClose={m.cancelMove}
        />
      )}
    </>
  );
}

export function Tags({
  m,
  className = "mt-6",
  heading = true,
}: {
  m: ItemDetailModel;
  className?: string;
  heading?: boolean;
}) {
  if (m.tags.length === 0) return null;
  return (
    <div className={className}>
      {heading && <h3 className={`text-start ${sectionHeading}`}>{m.t("tags")}</h3>}
      <div className="mt-2 flex flex-wrap gap-2">
        {m.tags.map((tag) => (
          <span
            key={tag}
            className="rounded-full bg-secondary px-2.5 py-1 text-xs text-secondary-foreground"
          >
            {tag}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Timeline({
  m,
  className = "mt-6 border-t border-border pt-5",
  heading = true,
}: {
  m: ItemDetailModel;
  className?: string;
  heading?: boolean;
}) {
  return (
    <section className={className}>
      {heading && <h3 className={sectionHeading}>{m.tx("Timeline")}</h3>}
      {m.history.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">{m.tx("No history recorded")}</p>
      )}
      <ol className="mt-3 space-y-3 border-s border-border ps-4">
        {m.history.map((h, i) => (
          <li key={i} className="relative">
            <span
              className="absolute -start-[21px] top-1.5 size-2.5 rounded-full"
              style={{ backgroundColor: RING_COLOR_VAR[h.ring] }}
            />
            <div className="text-sm font-medium text-card-foreground">
              {h.date} · {m.ringLabel(h.ring)}
            </div>
            <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
              {(h.note ?? "") || m.tx("No notes recorded")}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
