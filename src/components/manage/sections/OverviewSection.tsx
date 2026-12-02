import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { ADMIN_MFA_ANCHOR } from "@/lib/sign-in-cards";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDashed } from "lucide-react";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import { computeIndicators, countIndicators, type IndicatorKind } from "@/lib/radar-indicators";
import { useDependencyStatus } from "../use-dependency-status";
import { dependencyCheck, ssoStatus } from "@/lib/security-checklist";
import { UnmetSearchesKpi } from "@/components/insights/UnmetSearchesKpi";
import { OverdueRequestsKpi } from "@/components/requests/OverdueRequestsKpi";
import { GovAttentionKpi } from "@/components/gov/GovRules";
import { ReviewsAttentionKpi } from "@/components/ReviewsAttentionKpi";
import { QualityOverview } from "@/components/QualityOverview";
import { DeltaBadge, PartitionBar, StatBar, Timeline } from "@/components/ui/admin-display";
import { MOVE_WINDOW_DAYS, ringMovesIn, ringsByQuadrant } from "@/lib/overview-stats";
import { changedCount, layoutSummary } from "@/lib/layout-summary";

const ATTENTION: { kinds: IndicatorKind[]; ind: IndicatorKind; title: string }[] = [
  { kinds: ["review-overdue"], ind: "review-overdue", title: "Review overdue" },
  { kinds: ["security-blocked"], ind: "security-blocked", title: "Security not approved" },
  { kinds: ["security-pending"], ind: "security-pending", title: "Security pending review" },
  { kinds: ["licence-review"], ind: "licence-review", title: "Licence needs review" },
];

type Check = {
  ok: boolean | null;
  title: string;
  detail: string;
  section: string;
  hash?: string;
};

export default function OverviewSection() {
  const { items, settings, categories } = useRadarStore();
  const catLabel = useCategoryLabel();
  const { t, tx, tl } = useI18n();
  const { isAdmin } = useAuth();
  const features = useFeatures();
  const counts = useMemo(() => {
    const today = new Date();
    return countIndicators(items.map((i) => computeIndicators(i, today)));
  }, [items]);
  const moves = useMemo(() => ringMovesIn(items), [items]);
  const byQuadrant = useMemo(
    () =>
      ringsByQuadrant(
        items,
        categories.map((c) => c.id),
      ),
    [items, categories],
  );
  const depsOn = isAdmin && features.allowed("dependency_monitoring");
  const deps = useDependencyStatus(depsOn);

  const checks: Check[] = [
    {
      ok: settings.requireAdminMfa === true,
      title: tx("Admin MFA required"),
      detail: settings.requireAdminMfa
        ? tx("Admins confirm a second factor before using Settings.")
        : tx("Off — admins can use Settings without a second factor."),
      section: "sign-in",
      hash: ADMIN_MFA_ANCHOR,
    },
    {
      ok: !!(settings.ssoEnabled && settings.ssoDomain) || !!settings.allowedDomains?.length,
      title: tx("SSO or allowed domains"),
      detail:
        settings.ssoEnabled && settings.ssoDomain
          ? `${ssoStatus(settings)}.`
          : settings.allowedDomains?.length
            ? tx("Sign-up limited to {v}.", { v: settings.allowedDomains.join(", ") })
            : tx("Not configured — any email can request access."),
      section: "sign-in",
    },
  ];
  if (depsOn) {
    const dep = dependencyCheck(deps);
    checks.push({
      ok: dep.state === "unknown" ? null : dep.state === "ok",
      title: tx("Dependency scan — {label}", { label: tl(dep.label) }),
      detail: dep.detail,
      section: "monitoring",
    });
  }

  const recent = items
    .flatMap((it) => (it.history ?? []).map((h) => ({ it, h })))
    .sort((a, b) => String(b.h.date).localeCompare(String(a.h.date)))
    .slice(0, 8);

  return (
    <div className="space-y-6">
      <section aria-labelledby="ov-rings" className="space-y-3">
        <h3 id="ov-rings" className="font-display text-base font-semibold">
          {tx("{length} technologies by ring", { length: items.length })}
        </h3>
        <StatBar
          label={tx("Technologies by ring")}
          stats={RINGS.map((r) => ({
            label: t(`ring.${r}` as never),
            marker: RING_COLOR_VAR[r],
            value: items.filter((i) => i.ring === r).length,
            extra: moves[r] ? (
              <DeltaBadge
                value={moves[r]}
                label={tx("entered · {days} days", { days: MOVE_WINDOW_DAYS })}
              />
            ) : undefined,
          }))}
        />
        {byQuadrant.some((q) => q.total > 0) && (
          <div className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h4 className="text-sm font-semibold">{tx("Rings by quadrant")}</h4>
            {byQuadrant.map((q) => (
              <PartitionBar
                key={q.quadrant}
                title={tl(catLabel(q.quadrant))}
                summary={tx("{n} technologies", { n: q.total })}
                parts={RINGS.map((r) => ({
                  key: r,
                  label: t(`ring.${r}` as never),
                  value: q.rings[r],
                  color: RING_COLOR_VAR[r],
                }))}
              />
            ))}
          </div>
        )}
      </section>

      {isAdmin && features.allowed("unmet_searches") && <UnmetSearchesKpi />}
      {isAdmin && features.allowed("request_sla") && <OverdueRequestsKpi />}
      {isAdmin && features.allowed("governance_committee") && <GovAttentionKpi />}
      {isAdmin && features.allowed("reviews") && <ReviewsAttentionKpi />}
      {isAdmin && <QualityOverview />}

      <section aria-labelledby="ov-attention">
        <h3 id="ov-attention" className="mb-3 font-display text-base font-semibold">
          {tx("Needs attention")}
        </h3>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {ATTENTION.map((a) => {
            const n = a.kinds.reduce((sum, k) => sum + counts[k], 0);
            return (
              <li key={a.ind}>
                <Link
                  to="/manage"
                  search={{ section: "technologies", ind: a.ind }}
                  className="flex h-full flex-col gap-1 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary"
                >
                  <span className="text-sm text-muted-foreground">{tl(a.title)}</span>
                  <span
                    className={`font-display text-2xl font-semibold ${n ? "text-destructive" : "text-foreground"}`}
                  >
                    {n}
                  </span>
                  <span className="mt-auto inline-flex items-center gap-1 text-xs font-medium text-primary">
                    {tx("Show technologies")} <ArrowRight className="size-3.5" />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section
        aria-labelledby="ov-security"
        className="rounded-xl border border-border bg-card p-5"
      >
        <h3 id="ov-security" className="font-display text-base font-semibold">
          {tx("Security checklist")}
        </h3>
        <ul className="mt-3 divide-y divide-border">
          {checks.map((c) => (
            <li key={c.title} className="flex flex-wrap items-center gap-3 py-3">
              {c.ok === null ? (
                <CircleDashed className="size-5 text-muted-foreground" aria-hidden="true" />
              ) : c.ok ? (
                <CheckCircle2 className="size-5 text-primary" aria-hidden="true" />
              ) : (
                <AlertTriangle className="size-5 text-destructive" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">
                  {tl(c.title)}
                  <span className="sr-only">
                    {c.ok === null ? tx(" — unknown") : c.ok ? " — OK" : tx(" — needs attention")}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">{tl(c.detail)}</p>
              </div>
              {c.ok !== true && (
                <Link
                  to="/manage"
                  search={{ section: c.section }}
                  {...(c.hash ? { hash: c.hash } : {})}
                  className="inline-flex min-h-11 items-center gap-1 rounded-md border border-border px-3 text-sm font-medium hover:bg-accent"
                >
                  {tx("Fix")} <ArrowRight className="size-4" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>

      {isAdmin && <LayoutsInUse />}

      <section aria-labelledby="ov-recent" className="rounded-xl border border-border bg-card p-5">
        <h3 id="ov-recent" className="font-display text-base font-semibold">
          {tx("Recent updates")}
        </h3>
        {recent.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {tx("No ring changes recorded yet.")}
          </p>
        ) : (
          <div className="mt-3">
            <Timeline
              label={tx("Recent updates")}
              events={recent.map(({ it, h }, i) => ({
                key: `${it.id}-${i}`,
                color: RING_COLOR_VAR[h.ring],
                when: h.date,
                title: (
                  <Link
                    to="/tech/$itemId"
                    params={{ itemId: it.id }}
                    className="text-foreground hover:underline"
                  >
                    {it.name} · {t(`ring.${h.ring}` as never)}
                  </Link>
                ),
                detail: tl(h.note),
              }))}
            />
          </div>
        )}
      </section>
    </div>
  );
}

/** Page layout choices in force, grouped by area, with a link to change them. */
function LayoutsInUse() {
  const { settings } = useRadarStore();
  const { tx, tl } = useI18n();
  const groups = layoutSummary(settings);
  const changed = changedCount(groups);
  return (
    <section aria-labelledby="ov-layouts" className="rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="ov-layouts" className="font-display text-base font-semibold">
          {tx("Page layouts in use")}
        </h3>
        <Link
          to="/manage"
          search={{ section: "site-look", tab: "look" }}
          hash="look-pages"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          {tx("Change layouts")} <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <p className="text-xs text-muted-foreground">
        {changed
          ? tx("{n} choices differ from the defaults (marked).", { n: changed })
          : tx("Every page uses its default layout.")}
      </p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {groups.map((g) => (
          <div key={g.area} className="space-y-1 text-sm">
            <p className="text-xs font-semibold text-muted-foreground uppercase">{tl(g.area)}</p>
            <dl aria-label={tl(g.area)} className="space-y-1">
              {g.rows.map((r) => (
                <div key={r.label} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{tl(r.label)}</dt>
                  <dd
                    className={`m-0 text-end ${r.changed ? "font-semibold text-foreground" : ""}`}
                  >
                    {tl(r.value)}
                    {r.changed && <span className="sr-only"> {tx("(changed)")}</span>}
                    {r.changed && (
                      <span aria-hidden="true" className="ms-1 text-primary">
                        •
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
