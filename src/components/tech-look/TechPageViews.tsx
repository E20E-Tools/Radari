/**
 * Mission Brief, Decision Dossier and Signal Board layouts for /tech/$itemId. The route builds
 * every interactive piece (actions, facts, sections, permission-gated panels) once and passes it
 * in, so a layout only arranges them: content, actions and gates are identical in every layout.
 */
import type { CSSProperties, ReactNode } from "react";
import { PageHeading } from "@/components/PageHeading";
import { RadarChart } from "@/components/RadarChart";
import { Chip, IndicatorBadges, SiteBadge } from "@/components/item-detail/parts";
import type { ItemDetailModel } from "@/components/item-detail/use-item-detail-model";
import { useTechSignals } from "@/components/item-detail/use-tech-signals";
import type { PlottedBlip } from "@/lib/radar-geometry";
import type { TechPageLayout } from "@/lib/page-layouts";
import { bandMuted, bandStyle, reviewVital, riskTone, securityTone } from "@/lib/tech-look";
import { DecisionTriad, MeterBar, OwnerLine, ReadinessList, RingArc, Vital } from "./parts";

export interface TechViewParts {
  m: ItemDetailModel;
  blips: PlottedBlip[];
  breadcrumb: ReactNode;
  overview: { text: string; lang: string } | null;
  /** Follow, request change, Ask Archy, Manage, Share (already permission-gated). */
  actions: ReactNode;
  /** Owner, licence, security, review, objective, docs, ADR and tags (editors see "Missing"). */
  glance: ReactNode;
  /** Adopt clearance or re-check panel for signed-in people. */
  clearance: ReactNode;
  /** Risk and completeness card (signed-in). */
  health: ReactNode;
  /** Section index entries in page order. */
  nav: { id: string; label: string }[];
  activeTab: string;
  onNav: (id: string) => void;
  /** The page sections, already rendered as panels for this layout. */
  sections: ReactNode;
  /** Was-this-helpful feedback. */
  feedback: ReactNode;
}

function SectionIndex({
  p,
  className,
  vertical,
}: {
  p: TechViewParts;
  className: string;
  vertical: boolean;
}) {
  return (
    <nav aria-label="On this page" className={`print:hidden ${className}`}>
      <ul className={vertical ? "flex flex-col gap-1" : "flex gap-1 overflow-x-auto"}>
        {p.nav.map((n) => {
          const on = p.activeTab === n.id;
          return (
            <li key={n.id}>
              <a
                href={`#${n.id}`}
                aria-current={on ? "true" : undefined}
                onClick={() => p.onNav(n.id)}
                className={`flex min-h-11 items-center whitespace-nowrap rounded-xl px-3 text-sm ${
                  on
                    ? "bg-primary/15 font-semibold text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {n.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function VitalRow({ p, className = "" }: { p: TechViewParts; className?: string }) {
  const c = p.m.current;
  const signals = useTechSignals(c);
  const review = reviewVital(p.m.reviewDays);
  const tiles = [
    c.securityStatus && (
      <Vital
        key="sec"
        label="Security"
        value={c.securityStatus}
        tone={securityTone(c.securityStatus)}
        className="shadow-lg"
      />
    ),
    c.license && <Vital key="lic" label="Licence" value={c.license} className="shadow-lg" />,
    review && (
      <Vital
        key="rev"
        label="Next review"
        value={review.value}
        tone={review.tone}
        mono
        note={c.nextReviewDate}
        className="shadow-lg"
      >
        <MeterBar percent={review.filled} tone={review.tone} />
      </Vital>
    ),
    signals && (
      <Vital
        key="risk"
        label="Risk"
        value={`${signals.risk.score}/100 · ${signals.risk.level}`}
        tone={riskTone(signals.risk.level)}
        mono
        note={
          signals.dependents
            ? `${signals.dependents} technolog${signals.dependents === 1 ? "y depends" : "ies depend"} on it`
            : "Nothing depends on it yet"
        }
        className="shadow-lg"
      />
    ),
  ].filter(Boolean);
  if (!tiles.length) return null;
  return (
    <ul
      aria-label="Vital signs"
      className={`grid grid-cols-2 gap-3 lg:grid-cols-4 [&>li]:min-w-0 ${className}`}
    >
      {tiles.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  );
}

/* ---------------------------------- Mission Brief ---------------------------------- */

function BriefView({ p }: { p: TechViewParts }) {
  const { m } = p;
  return (
    <div className="pb-10">
      <section
        aria-labelledby="tech-title"
        className="relative overflow-hidden px-4 pb-24 pt-6 sm:px-8"
        style={bandStyle(m.ringColor)}
      >
        <div className="mx-auto max-w-7xl">
          <div className="inline-block max-w-full rounded-full bg-card px-4 py-1.5 text-card-foreground">
            {p.breadcrumb}
          </div>
          <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div className="min-w-0 space-y-4">
              <div className="flex w-fit flex-wrap gap-1.5 rounded-full bg-card p-1">
                <Chip>{m.quadrantLabel}</Chip>
                <Chip>{m.statusLabel}</Chip>
                <SiteBadge m={m} />
              </div>
              <div id="tech-title">
                <PageHeading inheritColor className="text-4xl font-bold leading-none sm:text-6xl">
                  {m.name}
                </PageHeading>
              </div>
              {p.overview && (
                <p lang={p.overview.lang} className={`max-w-2xl text-lg ${bandMuted}`}>
                  {p.overview.text}
                </p>
              )}
              <p className="max-w-2xl text-2xl font-medium leading-snug">{m.verdict}</p>
              <IndicatorBadges m={m} className="w-fit rounded-xl bg-card p-2 empty:hidden" />
              <div className="inline-flex max-w-full flex-wrap gap-2 rounded-2xl bg-card p-2 text-card-foreground">
                {p.actions}
              </div>
            </div>
            <div className="hidden lg:block">
              <RingArc ring={m.current.ring} ringLabel={m.ringLabel} size={340} />
            </div>
          </div>
        </div>
      </section>

      <div className="relative mx-auto -mt-16 max-w-7xl space-y-4 px-4 sm:px-8">
        <VitalRow p={p} />
        {p.clearance}
        <DecisionTriad item={m.current} className="bg-card" />
      </div>

      <div className="mx-auto mt-8 flex max-w-7xl flex-wrap gap-8 px-4 sm:px-8">
        <aside className="hidden w-56 shrink-0 lg:block">
          <div className="sticky top-24 space-y-4">
            <span className="px-3 text-xs font-semibold text-muted-foreground">On this page</span>
            <SectionIndex p={p} vertical className="" />
          </div>
        </aside>
        <div className="min-w-0 flex-[999_1_560px] space-y-5">
          <SectionIndex
            p={p}
            vertical={false}
            className="sticky top-[58px] z-30 -mx-4 border-b border-border bg-background/90 px-4 backdrop-blur lg:hidden"
          />
          <section
            aria-labelledby="ownership-heading"
            className="grid gap-6 rounded-2xl border border-border bg-card p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
          >
            <div className="space-y-4">
              <h2
                id="ownership-heading"
                className="font-display text-xl font-semibold text-card-foreground"
              >
                Ownership and facts
              </h2>
              <OwnerLine owner={m.current.techChampion} />
              <ReadinessList item={m.current} />
            </div>
            <div id="details">{p.glance}</div>
          </section>
          {p.health}
          {p.sections}
          {p.feedback}
        </div>
      </div>
    </div>
  );
}

/* --------------------------------- Decision Dossier --------------------------------- */

function DossierView({ p }: { p: TechViewParts }) {
  const { m } = p;
  const signals = useTechSignals(m.current);
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8">
      <div className="text-sm text-muted-foreground">{p.breadcrumb}</div>
      <div className="mt-6 flex flex-wrap gap-10">
        <div className="min-w-0 flex-[999_1_620px]">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className="tone-chip inline-flex items-center rounded-full px-3 py-1.5 text-sm font-semibold"
              style={{ "--tone": m.ringColor } as CSSProperties}
            >
              {m.ringLabel(m.current.ring)}
            </span>
            <span className="text-sm text-muted-foreground">
              {m.quadrantLabel}
              {m.reviewCountdown ? ` · review ${m.reviewCountdown}` : ""}
            </span>
            <SiteBadge m={m} />
          </div>
          <PageHeading className="mt-4 text-5xl font-extrabold leading-[0.95] tracking-tight sm:text-7xl">
            {m.name}
          </PageHeading>
          <p className="mt-5 max-w-3xl text-xl leading-relaxed text-muted-foreground sm:text-2xl">
            {p.overview && <span lang={p.overview.lang}>{p.overview.text} </span>}
            <strong className="font-semibold text-foreground">{m.verdict}</strong>
          </p>
          <IndicatorBadges m={m} className="mt-4" />
          <DecisionTriad item={m.current} className="mt-8 text-lg" />
          {p.clearance && <div className="mt-6">{p.clearance}</div>}
          <SectionIndex
            p={p}
            vertical={false}
            className="sticky top-[58px] z-30 -mx-4 mt-8 border-b border-border bg-background/90 px-4 backdrop-blur"
          />
          <div className="mt-6 space-y-12">{p.sections}</div>
          <div className="mt-10">{p.feedback}</div>
        </div>

        <aside aria-label="Fact sheet" className="w-full min-w-0 flex-[1_1_320px] lg:max-w-sm">
          <div className="space-y-4 lg:sticky lg:top-24">
            <div className="space-y-5 rounded-3xl p-6" style={bandStyle(m.ringColor)}>
              <RingArc ring={m.current.ring} ringLabel={m.ringLabel} size={260} />
              {signals && (
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className={bandMuted}>Record complete</dt>
                    <dd className="text-2xl font-semibold tabular-nums">{signals.data.percent}%</dd>
                  </div>
                  <div>
                    <dt className={bandMuted}>Risk</dt>
                    <dd className="text-2xl font-semibold tabular-nums">
                      {signals.risk.score}
                      <span className={`text-sm ${bandMuted}`}>/100 {signals.risk.level}</span>
                    </dd>
                  </div>
                </dl>
              )}
            </div>
            <div className="flex flex-wrap gap-2">{p.actions}</div>
            <div id="details" className="rounded-3xl border border-border bg-card p-5">
              {p.glance}
            </div>
            <div className="rounded-3xl border border-border bg-card p-5">
              <ReadinessList item={m.current} />
            </div>
            {p.health}
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ----------------------------------- Signal Board ----------------------------------- */

function BoardView({ p }: { p: TechViewParts }) {
  const { m } = p;
  const signals = useTechSignals(m.current);
  const review = reviewVital(m.reviewDays);
  const c = m.current;
  const tile = "min-w-0 rounded-3xl border border-border bg-card p-5 text-card-foreground";
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8">
      <div className="text-sm text-muted-foreground">{p.breadcrumb}</div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <PageHeading className="text-4xl font-bold leading-tight sm:text-5xl">
            {m.name}
          </PageHeading>
          {p.overview && (
            <p lang={p.overview.lang} className="mt-2 max-w-2xl text-lg text-muted-foreground">
              {p.overview.text}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">{p.actions}</div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-12">
        <section
          aria-label="Where it sits"
          className="flex flex-col gap-4 rounded-3xl p-6 md:col-span-5 md:row-span-2"
          style={bandStyle(m.ringColor)}
        >
          <span className={`text-sm font-semibold ${bandMuted}`}>Where it sits</span>
          <RingArc ring={c.ring} ringLabel={m.ringLabel} size={360} />
          <p className="text-2xl font-medium leading-snug">{m.verdict}</p>
          <IndicatorBadges m={m} className="w-fit rounded-xl bg-card p-2 empty:hidden" />
          <span className={`text-sm ${bandMuted}`}>
            {m.quadrantLabel} · {m.statusLabel}
          </span>
        </section>

        <div className={`${tile} md:col-span-3`}>
          <span className="text-sm font-semibold text-muted-foreground">Record complete</span>
          {signals ? (
            <>
              <p className="mt-2 text-4xl font-semibold tabular-nums">{signals.data.percent}%</p>
              <div className="mt-3">
                <MeterBar
                  percent={signals.data.percent}
                  tone={signals.data.percent === 100 ? "good" : "warn"}
                />
              </div>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Sign in to see record health.</p>
          )}
        </div>

        <div
          className={`${tile} md:col-span-4 ${review?.tone === "bad" ? "bg-destructive/10" : review?.tone === "warn" ? "bg-warning/10" : ""}`}
        >
          <span className="text-sm font-semibold text-muted-foreground">Next review</span>
          {review ? (
            <>
              <p className="mt-2 text-5xl font-semibold leading-none tabular-nums">
                {review.value}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">{c.nextReviewDate}</p>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">No review date recorded.</p>
          )}
        </div>

        <div className={`${tile} md:col-span-3`}>
          <span className="text-sm font-semibold text-muted-foreground">Security</span>
          <p
            className={`mt-2 flex items-center gap-2 text-2xl font-semibold ${securityTone(c.securityStatus) === "bad" ? "text-destructive" : ""}`}
          >
            {securityTone(c.securityStatus) !== "plain" && (
              <span
                aria-hidden="true"
                className={`size-3 rounded-full ${securityTone(c.securityStatus) === "good" ? "bg-success" : securityTone(c.securityStatus) === "bad" ? "bg-destructive" : "bg-warning"}`}
              />
            )}
            {c.securityStatus || "Not recorded"}
          </p>
        </div>

        <div className={`${tile} md:col-span-4`}>
          <span className="text-sm font-semibold text-muted-foreground">Risk and licence</span>
          <div className="mt-2 flex flex-wrap gap-6">
            {signals && (
              <p className="text-3xl font-semibold tabular-nums">
                {signals.risk.score}
                <span className="text-base text-muted-foreground">/100 {signals.risk.level}</span>
              </p>
            )}
            <p className="text-xl font-semibold">{c.license || "Licence not recorded"}</p>
          </div>
        </div>

        <div className="min-w-0 md:col-span-7">
          <DecisionTriad item={c} className="h-full bg-card" />
        </div>

        <div className={`${tile} space-y-4 md:col-span-5`}>
          <ReadinessList item={c} />
          {p.clearance}
        </div>

        <div className={`${tile} md:col-span-4`}>
          <span className="text-sm font-semibold text-muted-foreground">Owner</span>
          <div className="mt-3">
            <OwnerLine owner={c.techChampion} />
          </div>
        </div>

        <figure className={`${tile} radar-mini md:col-span-4`} aria-label="Position on the radar">
          <RadarChart blips={p.blips} onSelect={() => {}} highlightId={c.id} />
        </figure>

        <div id="details" className={`${tile} md:col-span-4`}>
          {p.glance}
        </div>
      </div>

      <SectionIndex
        p={p}
        vertical={false}
        className="sticky top-[58px] z-30 -mx-4 mt-8 border-b border-border bg-background/90 px-4 backdrop-blur"
      />
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2 [&>section:first-child]:lg:col-span-2 [&>section#discussion]:lg:col-span-2">
        {p.sections}
      </div>
      <div className="mt-6 space-y-4">
        {p.health}
        {p.feedback}
      </div>
    </div>
  );
}

export function TechPageView({
  layout,
  parts,
}: {
  layout: Exclude<TechPageLayout, "classic">;
  parts: TechViewParts;
}) {
  if (layout === "brief") return <BriefView p={parts} />;
  if (layout === "dossier") return <DossierView p={parts} />;
  return <BoardView p={parts} />;
}
