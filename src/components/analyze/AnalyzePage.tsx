import { DeltaBadge, EmptyState as SharedEmptyState } from "@/components/ui/admin-display";
import { Sparkline } from "@/components/ReportViews";
import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { AlertTriangle, ChevronRight, Inbox, RotateCcw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/components/PageHeading";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { navMeta } from "@/lib/nav-meta";
import { analyzeNav, isFiltered, toggleIn, EMPTY_FILTER, type FacetFilter } from "@/lib/analyze";
import { RINGS, RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";
import { useCategoryLabel } from "@/lib/radar-store";

/** Shared shell for every Analyze page: breadcrumb, header, sub-navigation, KPI strip, content. */
export function AnalyzePage({
  path,
  title,
  description,
  actions,
  meta,
  kpis,
  children,
  width = "max-w-7xl",
  section = "Analyze",
  subnav = true,
  bare = true,
}: {
  path: string;
  title: string;
  description: string;
  actions?: ReactNode;
  meta?: ReactNode;
  kpis?: ReactNode;
  children: ReactNode;
  width?: string;
  /** Breadcrumb parent; null shows only the page title. */
  section?: string | null;
  subnav?: boolean;
  /**
   * No breadcrumb or visible title block (owner request, 30 Nov 2026): the title stays as a
   * screen-reader h1; page actions, if any, keep their own row.
   */
  bare?: boolean;
}) {
  const Icon = navMeta(path).icon;
  const { tx, tl } = useI18n();
  return (
    <div className={`mx-auto ${width} space-y-5 px-4 py-6 sm:px-6`}>
      {bare ? (
        <>
          <PageHeading quiet>{title}</PageHeading>
          {/* Page navigation first, then this page's status line and actions. */}
          {subnav && <AnalyzeSubnav />}
          {(meta || actions) && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {meta ? <div className="text-xs text-muted-foreground">{meta}</div> : <span />}
              {actions && (
                <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <nav aria-label={tx("Breadcrumb")} className="text-xs text-muted-foreground print:hidden">
            <ol className="flex items-center gap-1">
              {section && (
                <>
                  <li>{tl(section)}</li>
                  <li aria-hidden="true">
                    <ChevronRight className="size-3" />
                  </li>
                </>
              )}
              <li aria-current="page" className="text-foreground">
                {title}
              </li>
            </ol>
          </nav>
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h1 className="font-display text-2xl font-semibold leading-tight text-foreground [overflow-wrap:anywhere]">
                  {title}
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">{description}</p>
                {meta && <div className="mt-1 text-xs text-muted-foreground">{meta}</div>}
              </div>
            </div>
            {actions && (
              <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>
            )}
          </header>
        </>
      )}
      {!bare && subnav && <AnalyzeSubnav />}
      {kpis && (
        <div
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
          role="list"
          aria-label={tx("Key figures")}
        >
          {kpis}
        </div>
      )}
      {children}
    </div>
  );
}

export function AnalyzeSubnav() {
  const { canEdit, isAdmin } = useAuth();
  const features = useFeatures();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { tx, tl } = useI18n();
  const pages = analyzeNav(canEdit || isAdmin, (p) => features.pathAllowed(p));
  if (pages.length < 2) return null;
  return (
    <nav aria-label={tx("Analyze pages")} className="-mx-1 overflow-x-auto print:hidden">
      <ul className="flex min-w-max gap-1.5 px-1 pb-1">
        {pages.map((p) => {
          const Icon = navMeta(p.to).icon;
          const active = pathname === p.to;
          return (
            <li key={p.to}>
              <Link
                to={p.to}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors ${
                  active
                    ? "border-primary bg-primary/10 font-medium text-foreground"
                    : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                <Icon className="size-4" aria-hidden="true" />
                {tl(p.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function Kpi({
  label,
  value,
  hint,
  tone,
  delta,
  trend,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: RingId;
  /** Change against an earlier period, shown as an arrow badge with text. */
  delta?: { value: number; label: string; good?: boolean };
  /** Values over time (oldest first), drawn as a small decorative line. */
  trend?: number[];
}) {
  return (
    <div role="listitem" className="rounded-xl border border-border bg-card p-4 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {tone && (
          <span
            className="size-2 rounded-full"
            style={{ background: RING_COLOR_VAR[tone] }}
            aria-hidden="true"
          />
        )}
        {label}
      </p>
      <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-foreground">
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      {delta && (
        <p className="mt-1.5">
          <DeltaBadge
            value={delta.value}
            label={delta.label}
            {...(delta.good !== undefined ? { good: delta.good } : {})}
          />
        </p>
      )}
      {trend && <Sparkline values={trend} />}
    </div>
  );
}

export function AnalyzeCard({
  title,
  description,
  actions,
  children,
  className = "",
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section
      aria-labelledby={title && id ? id : undefined}
      className={`min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5 ${className}`}
    >
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <h2 id={id} className="font-semibold text-card-foreground">
                {title}
              </h2>
            )}
            {description && <p className="text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function RingPill({ ring, label }: { ring: RingId; label?: string }) {
  const { t } = useI18n();
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-foreground"
      style={{
        borderColor: RING_COLOR_VAR[ring],
        background: `color-mix(in oklab, ${RING_COLOR_VAR[ring]} 15%, transparent)`,
      }}
    >
      <span className="size-1.5 rounded-full" style={{ background: RING_COLOR_VAR[ring] }} />
      {label ?? t(`ring.${ring}` as never)}
    </span>
  );
}

const chip = (on: boolean) =>
  `inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors ${
    on
      ? "border-primary bg-primary/10 text-foreground"
      : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"
  }`;

/** Search + quadrant chips + ring chips + Clear filters; `extra` adds page-specific controls. */
export function FilterToolbar({
  value,
  onChange,
  quadrants,
  rings = true,
  placeholder,
  counts,
  extra,
}: {
  value: FacetFilter;
  onChange: (f: FacetFilter) => void;
  quadrants?: string[];
  rings?: boolean;
  placeholder?: string;
  counts?: { quadrant?: Record<string, number>; ring?: Record<string, number> };
  extra?: ReactNode;
}) {
  const { t, tx } = useI18n();
  const label = useCategoryLabel();
  placeholder ??= tx("Search");
  return (
    <div className="space-y-2 print:hidden" role="search">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-52 flex-1">
          <span className="sr-only">{placeholder}</span>
          <Search
            className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={value.q}
            onChange={(e) => onChange({ ...value, q: e.target.value })}
            placeholder={placeholder}
            className="h-10 w-full rounded-md border border-input bg-background ps-9 pe-3 text-sm text-foreground"
          />
        </label>
        {extra}
        {isFiltered(value) && (
          <Button variant="ghost" size="sm" onClick={() => onChange(EMPTY_FILTER)}>
            <X className="size-4" aria-hidden="true" /> {tx("Clear filters")}
          </Button>
        )}
      </div>
      {(quadrants?.length || rings) && (
        <div className="flex flex-wrap gap-1.5">
          {quadrants?.map((q) => (
            <button
              key={q}
              type="button"
              aria-pressed={value.quadrants.includes(q)}
              onClick={() => onChange({ ...value, quadrants: toggleIn(value.quadrants, q) })}
              className={chip(value.quadrants.includes(q))}
            >
              {label(q)}
              {counts?.quadrant && (
                <span className="tabular-nums opacity-70">{counts.quadrant[q] ?? 0}</span>
              )}
            </button>
          ))}
          {rings &&
            RINGS.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={value.rings.includes(r)}
                onClick={() => onChange({ ...value, rings: toggleIn(value.rings, r) })}
                className={chip(value.rings.includes(r))}
              >
                <span className="size-2 rounded-full" style={{ background: RING_COLOR_VAR[r] }} />
                {t(`ring.${r}` as never)}
                {counts?.ring && (
                  <span className="tabular-nums opacity-70">{counts.ring[r] ?? 0}</span>
                )}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
  icon: Icon = Inbox,
}: {
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  icon?: typeof Inbox;
}) {
  // Same empty state as Settings (ui/admin-display), so every list says "nothing here" one way.
  return (
    <SharedEmptyState icon={<Icon className="size-5" />} title={title} actions={action}>
      {body}
    </SharedEmptyState>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { tx, tl } = useI18n();
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-8 text-center"
    >
      <AlertTriangle className="size-7 text-destructive" aria-hidden="true" />
      <p className="text-sm text-foreground">{tl(message)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCcw className="size-4" aria-hidden="true" /> {tx("Retry")}
        </Button>
      )}
    </div>
  );
}

export function AnalyzeSkeleton({ label }: { label?: string }) {
  const { tx } = useI18n();
  label ??= tx("Loading…");
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
