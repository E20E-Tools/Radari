import { PageHeading } from "@/components/PageHeading";
import { FeatureGate, useFeature, useFeatures } from "@/lib/feature-provider";
import { ItemAiHelpers } from "@/components/ai-tools/ItemAiHelpers";
import { AskArchyMenu } from "@/components/AskArchyMenu";
import { AdoptClearancePanel } from "@/components/AdoptClearancePanel";
import { AdoptRecheckPanel } from "@/components/AdoptRecheckPanel";
import { TechJourney } from "@/components/TechJourney";
import { TechHealthCard } from "@/components/TechHealthCard";
import { HealthScoreCard } from "@/components/health/HealthScoreCard";
import { ExitPlanPanel } from "@/components/exit-plan/ExitPlanPanel";
import { LifecyclePanel } from "@/components/LifecyclePanel";
import { technologyQuestions } from "@/lib/assistant-prompt";
import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { previewTechLayout } from "@/lib/layout-preview";
import { lastMove } from "@/lib/item-moves";
import { formatDate } from "@/lib/format-date";
import { LayoutPreviewBanner } from "@/components/appearance/LayoutPreviewBanner";
import { ItemTeams } from "@/components/ItemTeams";
import { AdrViewerButton } from "@/components/AdrViewer";
import { UsedBy } from "@/components/UsedBy";
import { ItemCommitteeDecision } from "@/components/ItemCommitteeDecision";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { trackRadar } from "@/lib/radar-track";
import { TechFeedback } from "@/components/TechFeedback";
import {
  Bell,
  BellRing,
  ChevronRight,
  ExternalLink,
  GitPullRequestArrow,
  Link2,
  Pencil,
  Printer,
  QrCode,
  Share2,
  ChevronDown,
} from "lucide-react";
import { useRadarStore } from "@/lib/radar-store";
import { useAuth } from "@/lib/auth";
import { useFollows } from "@/lib/follows";
import { supabase } from "@/integrations/supabase/client";
import { safeUrl } from "@/lib/item-guidance";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RadarChart } from "@/components/RadarChart";
import { useBlips } from "@/lib/radar-geometry";
import { RING_COLOR_VAR } from "@/lib/radar-types";
import { techPageTabs, type TechTab } from "@/lib/tech-summary";
import {
  useItemDetailModel,
  type ItemDetailModel,
} from "@/components/item-detail/use-item-detail-model";
import {
  Chip,
  DetailModals,
  IndicatorBadges,
  RingChip,
  SiteBadge,
  Tags,
  sectionHeading,
} from "@/components/item-detail/parts";
import { ManageMenu, RingSteps } from "@/components/item-detail/quick-parts";
import { copyTechLink } from "@/lib/copy-tech-link";
import { useI18n, type UiText } from "@/lib/i18n";
import { siteUrl } from "@/lib/site-url";
import {
  parseTechPageLayout,
  TECH_PAGE_LAYOUT_INFO,
  type TechPageLayout,
} from "@/lib/page-layouts";
import { TechPageView } from "@/components/tech-look/TechPageViews";
import { panelClass } from "@/lib/tech-look";

// Heavy panels load only when the page needs them.
const AiInsightPanel = lazy(() =>
  import("@/components/AiInsightPanel").then((m) => ({ default: m.AiInsightPanel })),
);
const AssessmentPanel = lazy(() =>
  import("@/components/AssessmentPanel").then((m) => ({ default: m.AssessmentPanel })),
);
const ItemDiscussion = lazy(() =>
  import("@/components/ItemDiscussion").then((m) => ({ default: m.ItemDiscussion })),
);

export const Route = createFileRoute("/tech/$itemId")({
  staticData: { sitemap: true }, // Load only the public projection so metadata never leaks internal fields.
  loader: async ({ params }) => {
    try {
      const { data } = await supabase
        .from("radar_items_public")
        .select("data")
        .eq("id", params.itemId)
        .maybeSingle();
      const d = (data?.data ?? null) as {
        name?: string;
        description?: string;
        ring?: string;
      } | null;
      return d;
    } catch {
      return null;
    }
  },
  head: ({ loaderData, params }) => {
    const name = loaderData?.name?.trim() || "Technology";
    const desc =
      (loaderData?.description ?? "").replace(/\s+/g, " ").trim().slice(0, 160) ||
      `Ring, guidance, licensing and change history for ${name}.`;
    const title = `${name} | Tech Radar`;
    const canonical = `${siteUrl()}/tech/${encodeURIComponent(params.itemId)}`;
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:type", content: "article" },
        { property: "og:url", content: canonical },
        { name: "twitter:card", content: "summary" },
      ],
      links: [{ rel: "canonical", href: canonical }],
    };
  },
  component: TechPage,
});

const TAB_LABEL: Record<TechTab, UiText> = {
  overview: "Overview",
  journey: "Journey",
  guidance: "Guidance",
  details: "Details",
  usage: "Usage",
  governance: "Governance",
  discussion: "Discussion",
};

function Panel({
  id,
  title,
  summary,
  look = "classic",
  children,
}: {
  id: TechTab;
  title: string;
  summary?: string;
  look?: TechPageLayout;
  children: ReactNode;
}) {
  if (look === "classic")
    return (
      <section
        id={id}
        aria-labelledby={`${id}-heading`}
        className="scroll-mt-32 rounded-xl border border-border bg-card p-5"
      >
        <h2
          id={`${id}-heading`}
          className="font-display text-lg font-semibold text-card-foreground"
        >
          {title}
        </h2>
        <div className="mt-3 space-y-4">{children}</div>
      </section>
    );
  const k = panelClass(look);
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className={k.section}>
      <div>
        <h2 id={`${id}-heading`} className={k.heading}>
          {title}
        </h2>
        {summary && (
          <p className={`text-sm text-muted-foreground ${look === "brief" ? "px-6 pt-3" : "mt-1"}`}>
            {summary}
          </p>
        )}
      </div>
      <div className={k.body}>{children}</div>
    </section>
  );
}

function LazyBox({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Skeleton className="h-24 w-full rounded-lg" />}>{children}</Suspense>;
}

/** Field row: hidden when empty for visitors; editors see "Missing" with an Edit shortcut. */
function Field({
  m,
  label,
  value,
  children,
}: {
  m: ItemDetailModel;
  label: UiText;
  value: string | undefined;
  children?: ReactNode;
}) {
  const v = (value ?? "").trim();
  if (!v && !m.actions.edit) return null;
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{m.tx(label)}</dt>
      <dd className="mt-0.5 whitespace-pre-line break-words text-sm text-card-foreground">
        {v ? (
          (children ?? v)
        ) : (
          <button
            type="button"
            onClick={m.startEdit}
            className="inline-flex min-h-11 items-center gap-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline print:hidden"
          >
            {m.tx("Missing")} <Pencil className="size-3" aria-hidden /> {m.tx("Edit")}
          </button>
        )}
        {!v && (
          <span className="hidden text-muted-foreground print:inline">{m.tx("Not recorded")}</span>
        )}
      </dd>
    </div>
  );
}

function FollowAction({ id }: { id: string }) {
  const { isFollowing, toggle } = useFollows();
  const { tx } = useI18n();
  const on = isFollowing(id);
  return (
    <Button
      variant="outline"
      size="sm"
      className="min-h-11"
      aria-pressed={on}
      onClick={() => toggle(id)}
    >
      {on ? <BellRing className="size-4" /> : <Bell className="size-4" />}
      {on ? tx("Following") : tx("Follow")}
    </Button>
  );
}

/** Copy link, QR code and print in one menu, so the page keeps a few clear actions. */
function ShareMenu({ id, name }: { id: string; name: string }) {
  const { tx } = useI18n();
  const [qr, setQr] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const showQr = () => {
    setQrOpen(true);
    if (qr) return;
    void import("qrcode").then((QR) =>
      QR.toDataURL(`${window.location.origin}/tech/${encodeURIComponent(id)}`, {
        margin: 1,
        width: 192,
      }).then(setQr),
    );
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="min-h-11">
            <Share2 className="size-4" aria-hidden="true" />
            {tx("Share")}
            <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => void copyTechLink(id)}>
            <Link2 className="size-4" aria-hidden="true" />
            {tx("Copy link")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={showQr}>
            <QrCode className="size-4" aria-hidden="true" />
            {tx("Show QR code")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => window.setTimeout(() => window.print(), 0)}>
            <Printer className="size-4" aria-hidden="true" />
            {tx("Print or save as PDF")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="w-auto max-w-xs">
          <DialogHeader>
            <DialogTitle>{tx("QR code")}</DialogTitle>
            <DialogDescription>{tx("Scan to open {name} on a phone.", { name })}</DialogDescription>
          </DialogHeader>
          {qr ? (
            <img
              src={qr}
              alt={tx("QR code linking to this technology")}
              width={192}
              height={192}
              className="mx-auto"
            />
          ) : (
            <Skeleton className="mx-auto size-48" />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function TechPage() {
  const { itemId } = Route.useParams();
  const { items, settings } = useRadarStore();
  const savedLook = parseTechPageLayout(settings.techPageLayout);
  const preview = previewTechLayout(useRouterState({ select: (s) => s.location.search }));
  const look = preview ?? savedLook;
  const allBlips = useBlips(items);
  const item = items.find((i) => i.id === itemId) ?? null;
  const m = useItemDetailModel(item, {});
  const { user } = useAuth();
  const features = useFeatures();
  const moveNoteOn = useFeature("move_note").allowed;
  const { tx } = useI18n();
  const [activeTab, setActiveTab] = useState<TechTab>("overview");
  useEffect(() => {
    trackRadar("tech", itemId);
  }, [itemId]);

  const c = m?.current;
  const related = c
    ? items.filter((i) => i.quadrant === c.quadrant && i.id !== c.id).slice(0, 8)
    : [];
  const has = (v: string | undefined) => !!(v ?? "").trim();
  const tabs = c
    ? techPageTabs({
        canEdit: !!m?.actions.edit,
        signedIn: !!user,
        hasGuidance: [c.whenToUse, c.whenNotToUse, c.recommendedAlternative].some(has),
        // Owner, licence, security, review, links and tags live in the "At a glance" sidebar.
        hasDetails: false,
        hasUsage: features.allowed("team_usage") || !!m?.insights.usedBy || related.length > 0,
        // Ring history now lives in the Journey tab.
        hasGovernance:
          features.allowed("assessments") ||
          features.allowed("governance_committee") ||
          (!!user && features.allowed("exit_plan_tracking")) ||
          (!!user && features.allowed("lifecycle_data")),
        discussionAllowed: features.allowed("discussion"),
        // The facts box sits at the top beside the overview, so it is not a section to jump to:
        // listing it made the scroll-spy highlight "Details" while reading the top of the page.
      }).filter((t) => t !== "details")
    : [];

  // Scroll-spy: highlight the section currently in view.
  const tabKey = tabs.join(",");
  useEffect(() => {
    if (!tabKey) return;
    const els = tabKey
      .split(",")
      .map((id) => document.getElementById(id))
      .filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActiveTab(top.target.id as TechTab);
      },
      { rootMargin: "-140px 0px -55% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [tabKey]);

  if (!m || !c)
    return (
      <div className="mx-auto max-w-4xl px-4 py-10">
        <nav aria-label={tx("Breadcrumb")} className="text-sm">
          <Link to="/technologies" className="text-primary hover:underline">
            {tx("Technologies")}
          </Link>
        </nav>
        <p className="mt-6 text-muted-foreground">{tx("Technology not found")}</p>
      </div>
    );

  const blips = allBlips.filter((b) => b.item.id === c.id);
  const docs = safeUrl(c.documentationUrl);
  const adr = safeUrl(c.adrUrl);
  const color = m.ringColor;
  const rationale = m.rationale.text !== "Not provided" ? m.rationale : null;
  const overview = m.overview.text !== "Not provided" ? m.overview : null;
  // Signed-in readers see why it was last moved (visitors' data carries no move notes).
  const move = user && moveNoteOn ? lastMove(c) : null;

  const breadcrumb = (
    <nav aria-label={tx("Breadcrumb")} className="text-sm text-muted-foreground print:hidden">
      <ol className="flex flex-wrap items-center gap-1">
        <li>
          <Link to="/technologies" className="hover:text-foreground hover:underline">
            {tx("Technologies")}
          </Link>
        </li>
        <li aria-hidden>
          <ChevronRight className="size-3.5" />
        </li>
        <li>
          <Link
            to="/sections/$sectionId"
            params={{ sectionId: c.quadrant }}
            className="hover:text-foreground hover:underline"
          >
            {m.quadrantLabel}
          </Link>
        </li>
        <li aria-hidden>
          <ChevronRight className="size-3.5" />
        </li>
        <li aria-current="page" className="text-foreground">
          {m.name}
        </li>
      </ol>
    </nav>
  );
  const actions = (
    <>
      <FeatureGate feature="follows">
        <FollowAction id={c.id} />
      </FeatureGate>
      {m.actions.requestChange && (
        <Button asChild variant="outline" size="sm" className="min-h-11">
          <Link to="/requests" search={{ item: c.id }}>
            <GitPullRequestArrow className="size-4" />
            {tx("Request change")}
          </Link>
        </Button>
      )}
      {m.actions.askAssistant && (
        <AskArchyMenu questions={technologyQuestions(c.name)} className="min-h-11" />
      )}
      <ManageMenu m={m} />
      <ShareMenu id={c.id} name={c.name} />
    </>
  );
  const health = (
    <div className="space-y-3">
      <TechHealthCard item={c} canEdit={!!m.actions.edit} onEdit={m.startEdit} />
      <HealthScoreCard item={c} />
    </div>
  );
  const clearance = user ? (
    c.ring !== "adopt" ? (
      <AdoptClearancePanel itemId={c.id} />
    ) : (
      <AdoptRecheckPanel itemId={c.id} />
    )
  ) : null;
  const glance = (
    <>
      <h2 id="details-heading" className="text-sm font-semibold text-card-foreground">
        {tx("At a glance")}
      </h2>
      <dl className="mt-2 space-y-3">
        <Field m={m} label="Owner" value={c.techChampion} />
        <Field m={m} label="Licence" value={c.license} />
        <Field m={m} label="Security" value={c.securityStatus} />
        <Field m={m} label="Next review" value={c.nextReviewDate}>
          {c.nextReviewDate}
          {m.reviewCountdown && (
            <span
              className={
                m.reviewDays !== null && m.reviewDays < 0
                  ? " text-destructive"
                  : " text-muted-foreground"
              }
            >
              {" "}
              ({m.reviewCountdown})
            </span>
          )}
        </Field>
        <Field m={m} label="Strategy objective" value={c.strategyObjective} />
        <Field m={m} label="Documentation" value={c.documentationUrl}>
          {docs ? (
            <a
              href={docs}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              {tx("Open documentation")} <ExternalLink className="size-3 shrink-0" />
            </a>
          ) : undefined}
        </Field>
        <Field m={m} label="Internal ADR / RFC" value={c.adrUrl}>
          {adr ? (
            <span className="flex flex-wrap items-center gap-2">
              <a
                href={adr}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                {tx("Open the decision record")} <ExternalLink className="size-3 shrink-0" />
              </a>
              <FeatureGate feature="adr_viewer">
                <AdrViewerButton url={adr} />
              </FeatureGate>
            </span>
          ) : undefined}
        </Field>
      </dl>
      <Tags m={m} className="mt-4" />
    </>
  );
  const sections = (
    <>
      <Panel
        look={look}
        summary={tx("The reasoning behind its ring")}
        id="overview"
        title={tx("Why it is in {ring}", { ring: m.ringLabel(c.ring) })}
      >
        {rationale ? (
          <p
            lang={rationale.lang}
            className="max-w-prose whitespace-pre-line text-base leading-relaxed text-card-foreground"
          >
            {rationale.text}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">{tx("No rationale recorded yet.")}</p>
        )}
        {move && (
          <p className="mt-3 max-w-prose border-l-2 border-primary/50 pl-3 text-sm text-card-foreground">
            <span className="font-medium">
              {tx(move.added ? "Added in {ring} on {date}:" : "Moved to {ring} on {date}:", {
                ring: m.ringLabel(move.ring),
                date: formatDate(`${move.date}T12:00:00`),
              })}
            </span>{" "}
            {move.note}
          </p>
        )}
        {/* AI tools are actions, not content: kept off the printed page. */}
        <div className="space-y-4 print:hidden">
          {m.insights.ai && (
            <FeatureGate feature="ai_insights">
              <LazyBox>
                <AiInsightPanel item={c} />
              </LazyBox>
            </FeatureGate>
          )}
          <ItemAiHelpers item={c} />
        </div>
      </Panel>

      {tabs.includes("journey") && (
        <Panel
          look={look}
          summary={tx("Every stage since it entered the radar")}
          id="journey"
          title={tx("Its journey on the radar")}
        >
          <p className="-mt-2 mb-4 text-sm text-muted-foreground">
            {tx(
              "Every stage from when it entered the radar to today, how long it stayed and what happened in each.",
            )}
          </p>
          <TechJourney item={c} />
        </Panel>
      )}

      {tabs.includes("guidance") && (
        <Panel
          look={look}
          summary={tx("When to use it, when not, and what else to consider")}
          id="guidance"
          title={tx("Guidance")}
        >
          <dl className="grid gap-4 sm:grid-cols-3">
            <Field m={m} label="When to use" value={c.whenToUse} />
            <Field m={m} label="When not to use" value={c.whenNotToUse} />
            <Field m={m} label="Recommended alternative" value={c.recommendedAlternative} />
          </dl>
        </Panel>
      )}

      {tabs.includes("usage") && (
        <Panel
          look={look}
          summary={tx("Who uses it, what relies on it and its neighbours")}
          id="usage"
          title={tx("Usage")}
        >
          <FeatureGate feature="team_usage">
            <ItemTeams itemId={c.id} legacyNote={c.teamsUsing} />
          </FeatureGate>
          {m.insights.usedBy && <UsedBy itemId={c.id} />}
          {related.length > 0 && (
            <div>
              <h3 className={sectionHeading}>
                {tx("Related in {name}", { name: m.quadrantLabel })}
              </h3>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {related.map((r) => (
                  <li key={r.id}>
                    <Link
                      to="/tech/$itemId"
                      params={{ itemId: r.id }}
                      className="flex min-h-11 items-center gap-2 rounded-md px-2 text-sm hover:bg-accent"
                    >
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: RING_COLOR_VAR[r.ring] }}
                      />
                      {r.name ?? ""}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      )}

      {tabs.includes("governance") && (
        <Panel
          look={look}
          summary={tx("Assessment, committee decisions and lifecycle")}
          id="governance"
          title={tx("Governance")}
        >
          <FeatureGate feature="lifecycle_data">
            <LifecyclePanel itemId={c.id} name={c.name} />
          </FeatureGate>
          {m.insights.assessments && (
            <FeatureGate feature="assessments">
              <LazyBox>
                <AssessmentPanel item={c} />
              </LazyBox>
            </FeatureGate>
          )}
          <FeatureGate feature="governance_committee">
            <ItemCommitteeDecision itemId={c.id} />
          </FeatureGate>
          {user && (
            <FeatureGate feature="exit_plan_tracking">
              <ExitPlanPanel item={c} />
            </FeatureGate>
          )}
        </Panel>
      )}

      {tabs.includes("discussion") && (
        <Panel
          look={look}
          summary={tx("Questions and answers from the community")}
          id="discussion"
          title={tx("Discussion")}
        >
          <FeatureGate feature="discussion">
            <LazyBox>
              <ItemDiscussion itemId={c.id} />
            </LazyBox>
          </FeatureGate>
        </Panel>
      )}
    </>
  );
  const feedback = <TechFeedback itemId={c.id} className="mt-6" />;
  const nav = tabs.map((id) => ({ id, label: tx(TAB_LABEL[id]) }));
  const layoutName = (id: TechPageLayout) =>
    TECH_PAGE_LAYOUT_INFO.find((l) => l.id === id)?.name ?? id;
  const previewBanner = preview ? (
    <div className="px-4 sm:px-6">
      <LayoutPreviewBanner
        previewName={layoutName(preview)}
        savedName={layoutName(savedLook)}
        closeTo={
          <Link
            to="/tech/$itemId"
            params={{ itemId }}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Close preview
          </Link>
        }
      />
    </div>
  ) : null;

  if (look !== "classic")
    return (
      <>
        {previewBanner}
        <DetailModals m={m} />
        <TechPageView
          layout={look}
          parts={{
            m,
            blips,
            breadcrumb,
            overview,
            actions,
            glance,
            clearance,
            health: user ? health : null,
            nav,
            activeTab,
            onNav: (id) => setActiveTab(id as TechTab),
            sections,
            feedback,
          }}
        />
      </>
    );

  return (
    <>
      {previewBanner}
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {breadcrumb}

        <section className="relative mt-3 overflow-hidden rounded-2xl border border-border bg-card">
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-1"
            style={{ backgroundColor: color }}
          />
          <div className="grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
            <div className="min-w-0">
              <PageHeading className="text-3xl sm:text-4xl">{m.name}</PageHeading>
              {overview && (
                <p
                  lang={overview.lang}
                  className="mt-2 max-w-prose whitespace-pre-line text-base leading-relaxed text-muted-foreground"
                >
                  {overview.text}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Chip>{m.quadrantLabel}</Chip>
                <RingChip m={m} />
                <Chip>{m.statusLabel}</Chip>
                <SiteBadge m={m} />
              </div>
              <div
                className="mt-5 max-w-xl rounded-xl p-4"
                style={{ background: `color-mix(in oklab, ${color} 10%, var(--card))` }}
              >
                <p className="text-base font-medium text-card-foreground">{m.verdict}</p>
                <RingSteps m={m} className="mt-3 max-w-sm" />
                <IndicatorBadges m={m} className="mt-3" />
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2 print:hidden sm:flex sm:flex-wrap [&>*]:w-full sm:[&>*]:w-auto">
                {actions}
              </div>
              <div className="mt-5 grid gap-4 print:hidden xl:grid-cols-2">
                {health}
                {clearance}
              </div>
            </div>
            {/* Side column: where it sits on the radar and the key facts (editable when missing). */}
            <aside aria-label={tx("Summary")} className="min-w-0 space-y-4">
              <figure
                className="radar-mini mx-auto w-48 lg:w-56"
                aria-label={tx("Position on the radar")}
              >
                <RadarChart blips={blips} onSelect={() => {}} highlightId={c.id} />
                <figcaption className="mt-1 text-center text-xs text-muted-foreground">
                  {m.ringLabel(c.ring)} · {m.quadrantLabel}
                </figcaption>
              </figure>
              <aside
                id="details"
                aria-labelledby="details-heading"
                className="scroll-mt-32 rounded-xl border border-border p-4"
              >
                {glance}
              </aside>
            </aside>
          </div>
        </section>
        <DetailModals m={m} />

        <nav
          aria-label={tx("On this page")}
          className="sticky top-[58px] z-30 -mx-4 mt-5 overflow-x-auto border-b border-border bg-background/85 px-4 backdrop-blur sm:top-[74px] print:hidden"
        >
          <ul className="flex gap-1">
            {tabs.map((id) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  aria-current={activeTab === id ? "true" : undefined}
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium ${
                    activeTab === id
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tx(TAB_LABEL[id])}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="mt-5">
          <div className="min-w-0 space-y-5">
            {sections}
            {feedback}
          </div>
        </div>
      </div>
    </>
  );
}
