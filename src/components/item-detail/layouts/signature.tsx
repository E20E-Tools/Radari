/**
 * Quick panels for the Mission Brief, Decision Dossier and Signal Board looks. Each adds its own
 * header and summary visuals, then the shared QuickBody keeps the fixed reading order (components-01).
 */
import type { CSSProperties } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bandMuted, bandStyle, reviewVital, riskTone, securityTone } from "@/lib/tech-look";
import {
  DecisionTriad,
  MeterBar,
  ReadinessList,
  RingArc,
  Vital,
} from "@/components/tech-look/parts";
import {
  Chip,
  DetailDescription,
  DetailModals,
  DetailTitle,
  SiteBadge,
  type LayoutProps,
} from "../parts";
import { QuickBody } from "../quick-parts";
import { useTechSignals } from "../use-tech-signals";
import type { ItemDetailModel } from "../use-item-detail-model";

function BandClose({ m }: { m: ItemDetailModel }) {
  return (
    <DialogPrimitive.Close asChild>
      <Button
        variant="ghost"
        size="icon"
        aria-label={m.t("close")}
        className="size-11 shrink-0 border border-white/25 text-inherit hover:bg-white/10 hover:text-inherit print:hidden"
      >
        <X className="size-4" />
      </Button>
    </DialogPrimitive.Close>
  );
}

function Vitals({ m, columns }: { m: ItemDetailModel; columns: string }) {
  const c = m.current;
  const signals = useTechSignals(c);
  const review = reviewVital(m.reviewDays);
  const tiles = [
    c.securityStatus && (
      <Vital
        key="sec"
        label="Security"
        value={c.securityStatus}
        tone={securityTone(c.securityStatus)}
      />
    ),
    review && (
      <Vital key="rev" label="Next review" value={review.value} tone={review.tone} mono>
        <MeterBar percent={review.filled} tone={review.tone} />
      </Vital>
    ),
    c.license && <Vital key="lic" label="Licence" value={c.license} />,
    signals && (
      <Vital
        key="risk"
        label="Risk"
        value={`${signals.risk.score}/100 ${signals.risk.level}`}
        tone={riskTone(signals.risk.level)}
        mono
      />
    ),
  ].filter(Boolean);
  if (!tiles.length) return null;
  return <div className={`grid gap-2 ${columns}`}>{tiles}</div>;
}

/** Mission Brief: dark ring-tinted header with the verdict, then four vital signs. */
export function BriefLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background">
      <DetailModals m={m} />
      <header className="px-5 pb-14 pt-5" style={bandStyle(m.ringColor)}>
        <div className="flex items-start justify-between gap-3">
          <span className={`text-sm ${bandMuted}`}>{m.quadrantLabel}</span>
          <BandClose m={m} />
        </div>
        <DetailTitle m={m} className="font-display text-3xl font-bold leading-tight" />
        <DetailDescription m={m} className="sr-only" />
        <p className="mt-3 text-lg font-medium leading-snug">{m.verdict}</p>
      </header>
      <div className="-mt-10 px-4">
        <Vitals m={m} columns="grid-cols-2" />
      </div>
      <div className="space-y-5 p-5">
        <QuickBody m={m} onClose={onClose} steps={false} />
      </div>
    </div>
  );
}

/** Decision Dossier: editorial header, use/avoid block and the record readiness checklist. */
export function DossierLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-card p-5 text-card-foreground">
      <DetailModals m={m} />
      <div className="flex items-start justify-between gap-3">
        <span
          className="tone-chip inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold"
          style={{ "--tone": m.ringColor } as CSSProperties}
        >
          {m.ringLabel(m.current.ring)}
          {m.reviewCountdown && <span className="font-normal">· review {m.reviewCountdown}</span>}
        </span>
        <DialogPrimitive.Close asChild>
          <Button
            variant="outline"
            size="icon"
            aria-label={m.t("close")}
            className="size-11 shrink-0"
          >
            <X className="size-4" />
          </Button>
        </DialogPrimitive.Close>
      </div>
      <DetailTitle
        m={m}
        className="mt-4 font-display text-4xl font-extrabold leading-none tracking-tight"
      />
      <DetailDescription m={m} className="mt-2 text-sm text-muted-foreground" />
      <DecisionTriad item={m.current} compact className="mt-5" />
      <div className="mt-5 border-t-2 border-foreground pt-4">
        <ReadinessList item={m.current} compact />
      </div>
      <div className="mt-5 border-t-2 border-foreground pt-5">
        <QuickBody m={m} onClose={onClose} />
      </div>
    </div>
  );
}

/** Signal Board: a dark ring tile and small signal tiles above the shared body. */
export function BoardLayout({ m, onClose }: LayoutProps) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-muted/40 p-4">
      <DetailModals m={m} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-sm text-muted-foreground">{m.quadrantLabel}</span>
          <DetailTitle
            m={m}
            className="font-display text-3xl font-bold leading-tight text-foreground"
          />
          <DetailDescription m={m} className="sr-only" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip>{m.statusLabel}</Chip>
            <SiteBadge m={m} />
          </div>
        </div>
        <DialogPrimitive.Close asChild>
          <Button
            variant="secondary"
            size="icon"
            aria-label={m.t("close")}
            className="size-11 shrink-0"
          >
            <X className="size-4" />
          </Button>
        </DialogPrimitive.Close>
      </div>
      <div className="mt-4 grid gap-2 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section
          aria-label="Position"
          className="flex flex-col items-center justify-center gap-2 rounded-2xl p-4 text-center"
          style={bandStyle(m.ringColor)}
        >
          <RingArc ring={m.current.ring} ringLabel={m.ringLabel} size={220} />
          <p className="text-sm font-medium">{m.verdict}</p>
        </section>
        <Vitals m={m} columns="grid-cols-2" />
      </div>
      <div className="mt-4 rounded-2xl border border-border bg-card p-4 text-card-foreground">
        <QuickBody m={m} onClose={onClose} variant="bento" steps={false} />
      </div>
    </div>
  );
}
