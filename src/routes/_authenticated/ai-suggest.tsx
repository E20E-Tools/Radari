import { guardFeatureRoute, useFeatures } from "@/lib/feature-provider";
import { MoveRecommendationDetails } from "@/components/ai-suggest/MoveRecommendationDetails";
import { useMoveExplanation } from "@/components/ai-suggest/use-move-explanation";
import { MoveReasonFields } from "@/components/requests/MoveReasonFields";
import { useStoredText } from "@/lib/stored-text";
import { composeMoveReason, moveReasonError } from "@/lib/move-reason";
import { parseMoveDetails } from "@/lib/ai-insights";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Suspense, useCallback, useMemo, useState } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { aiSuggestQuery } from "@/lib/ai-suggest-query";
import { AiSuggestLoading } from "@/components/AiSuggestLoading";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { formatRunTime, type Candidate, type RingReview } from "@/lib/ai-insights";
import {
  candidateKey,
  reviewKey,
  suggestionEntries,
  runOutcome,
  suggestionStats,
  type SuggestEntry,
  suggestionsCsv,
  suggestionsTable,
  type SuggestRow,
} from "@/lib/ai-suggest";
import {
  approveSuggestedCandidate,
  approveSuggestedMove,
  reviewSuggestItem,
} from "@/lib/ai-suggest.functions";
import { runMonthlyReviewNow } from "@/lib/ai-insights.functions";
import { exportExcel } from "@/lib/report-export";
import {
  ArrowRight,
  Check,
  Clock,
  Download,
  FileSpreadsheet,
  Info,
  Lock,
  Play,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { RINGS, type RingId } from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EMPTY_FILTER, downloadText, matchesFacets, type FacetFilter } from "@/lib/analyze";
import {
  AnalyzePage,
  EmptyState,
  ErrorState,
  FilterToolbar,
  Kpi,
  RingPill,
} from "@/components/analyze/AnalyzePage";

export const Route = createFileRoute("/_authenticated/ai-suggest")({
  staticData: { sitemap: false },
  beforeLoad: () => guardFeatureRoute("ai_analyst"),
  loader: async ({ context }) => {
    // Identity only for cache isolation; the managed parent and server own authorization.
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id ?? "signed-out";
    // Start immediately after route gates; Suspense displays stable space while it settles.
    void context.queryClient.ensureQueryData(aiSuggestQuery(userId)).catch(() => {});
    return { userId };
  },
  pendingMs: 0,
  pendingMinMs: 0,
  pendingComponent: AiSuggestLoading,
  errorComponent: AiSuggestError,
  notFoundComponent: () => <AiSuggestNotFound />,
  head: () => ({
    meta: [
      { title: "AI Suggest — Tech Radar" },
      {
        name: "description",
        content:
          "Monthly AI search for new radar candidates and ring-move reviews, with admin approval, reports and run history.",
      },
      { property: "og:title", content: "AI Suggest — Tech Radar" },
      {
        property: "og:description",
        content:
          "Monthly AI technology suggestions reviewed by administrators before reaching the radar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AdminMfaRequired>
      <Suspense fallback={<AiSuggestLoading />}>
        <AiSuggestPage />
      </Suspense>
    </AdminMfaRequired>
  ),
});

function AiSuggestNotFound() {
  const { tx } = useI18n();
  return <p className="p-8">{tx("Suggestions not found.")}</p>;
}

function AiSuggestError() {
  const router = useRouter();
  const { tx } = useI18n();
  return (
    <AnalyzePage
      path="/ai-suggest"
      title={tx("AI Suggest")}
      description={tx("Monthly AI ideas for new technologies and ring moves, reviewed by admins.")}
    >
      <ErrorState
        message={tx("We couldn't load the suggestions. Check your connection and try again.")}
        onRetry={() => void router.invalidate()}
      />
    </AnalyzePage>
  );
}

type Sort = "newest" | "name" | "ring";

function AiSuggestPage() {
  const { canEdit, isAdmin, loading } = useAuth();
  const features = useFeatures();
  const { tx, tl } = useI18n();
  const { userId } = Route.useLoaderData();
  const queryClient = useQueryClient();
  const { items } = useRadarStore();
  const { data: result } = useSuspenseQuery(aiSuggestQuery(userId));
  const runNow = useServerFn(runMonthlyReviewNow);
  const reviewItem = useServerFn(reviewSuggestItem);
  const approveCandidate = useServerFn(approveSuggestedCandidate);
  const approveMove = useServerFn(approveSuggestedMove);

  const rows = useMemo(() => (result.ok ? result.rows : []), [result]);
  const [busy, setBusy] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [tab, setTab] = useState<"candidate" | "move">("candidate");
  const [filter, setFilter] = useState<FacetFilter>(EMPTY_FILTER);
  const [sort, setSort] = useState<Sort>("newest");
  const loadError = result.ok ? "" : result.error;
  const [editCandidate, setEditCandidate] = useState<{ row: SuggestRow; c: Candidate } | null>(
    null,
  );
  const [editMove, setEditMove] = useState<{ row: SuggestRow; r: RingReview } | null>(null);

  const load = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: aiSuggestQuery(userId).queryKey });
  }, [queryClient, userId]);

  const entries = useMemo(() => suggestionEntries(rows), [rows]);
  const quadrantOf = useCallback(
    (e: SuggestEntry) =>
      e.kind === "candidate" ? e.c.quadrant : (items.find((i) => i.id === e.r.ref)?.quadrant ?? ""),
    [items],
  );

  if (loading) return null;
  if (!canEdit)
    return (
      <AnalyzePage
        path="/ai-suggest"
        title={tx("AI Suggest")}
        description={tx(
          "Monthly AI ideas for new technologies and ring moves, reviewed by admins.",
        )}
      >
        <EmptyState
          icon={Lock}
          title={tx("AI Suggest is for editors and admins")}
          body={tx("Ask an administrator for editor access if you need to review AI suggestions.")}
        />
      </AnalyzePage>
    );

  const stats = suggestionStats(entries);
  const lastRun = rows[0]?.created_at ?? null;
  const quadrants = [...new Set(entries.map(quadrantOf).filter(Boolean))].sort();
  const shown = entries
    .filter((e) => e.kind === tab)
    .filter((e) =>
      matchesFacets(
        {
          text:
            e.kind === "candidate"
              ? [e.c.name, e.c.reason, e.c.source]
              : [e.r.name, e.r.reason, e.r.source],
          quadrant: quadrantOf(e),
          ring: e.kind === "candidate" ? e.c.ring : e.r.suggested,
        },
        filter,
      ),
    )
    .sort((a, b) => {
      const name = (e: SuggestEntry) => (e.kind === "candidate" ? e.c.name : e.r.name);
      const ring = (e: SuggestEntry) =>
        RINGS.indexOf(e.kind === "candidate" ? e.c.ring : e.r.suggested);
      if (sort === "name") return name(a).localeCompare(name(b));
      if (sort === "ring") return ring(a) - ring(b) || name(a).localeCompare(name(b));
      return b.row.created_at.localeCompare(a.row.created_at);
    });

  const run = async () => {
    setBusy(true);
    try {
      const r = await runNow({ data: { requestId: crypto.randomUUID() } });
      if (r.ok) {
        const out = runOutcome(r.results);
        toast[out.tone](tl(out.text));
        await load();
      } else toast.error(tl(r.error));
    } catch (e) {
      toast.error(tl((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async (row: SuggestRow, key: string) => {
    const r = await reviewItem({ data: { suggestionId: row.id, key, status: "dismissed" } });
    if (r.ok) {
      toast.success(tx("Dismissed"));
      await load();
    } else toast.error(tl(r.error));
  };

  const exportCsv = () =>
    downloadText(suggestionsCsv(rows), `ai-suggest-${rows[0]?.period ?? "empty"}.csv`);

  const exportXlsx = async () => {
    setExportingExcel(true);
    try {
      await exportExcel([suggestionsTable(rows)], `ai-suggest-${rows[0]?.period ?? "empty"}`);
    } catch {
      toast.error(tx("Could not export Excel. Please try again."));
    } finally {
      setExportingExcel(false);
    }
  };

  const status = loadError ? tx("Needs attention") : lastRun ? tx("Up to date") : tx("No runs yet");

  return (
    <AnalyzePage
      path="/ai-suggest"
      title={tx("AI Suggest")}
      description={tx("Monthly AI ideas for new technologies and ring moves, reviewed by admins.")}
      meta={
        <span className="inline-flex flex-wrap items-center gap-2">
          <Clock className="size-3.5" aria-hidden="true" />
          {lastRun ? tx("Last run {date}", { date: formatRunTime(lastRun) }) : tx("No runs yet")}
          <span className="rounded-full border border-border px-2 py-0.5">{status}</span>
        </span>
      }
      actions={
        <>
          {features.allowed("reports_activity") && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void exportXlsx()}
                disabled={!rows.length || exportingExcel}
                aria-busy={exportingExcel}
              >
                <FileSpreadsheet className="size-4" aria-hidden="true" />
                {exportingExcel ? tx("Exporting…") : tx("Export Excel")}
              </Button>
              <Button size="sm" variant="outline" onClick={exportCsv} disabled={!rows.length}>
                <Download className="size-4" aria-hidden="true" />
                {tx("Export CSV")}
              </Button>
            </>
          )}
          {features.allowed("print_pdf") && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => window.print()}
              disabled={!rows.length}
            >
              <Printer className="size-4" aria-hidden="true" />
              {tx("Print / PDF")}
            </Button>
          )}
          {isAdmin && features.allowed("ai_monthly_review") && (
            <Button size="sm" disabled={busy} onClick={() => void run()}>
              <Play className="size-4" aria-hidden="true" />
              {busy ? tx("Running…") : tx("Run now")}
            </Button>
          )}
        </>
      }
      kpis={
        <>
          <Kpi label={tx("Candidates")} value={stats.candidates} hint={tx("New technologies")} />
          <Kpi
            label={tx("Suggested moves")}
            value={stats.moves}
            hint={tx("Existing technologies")}
          />
          <Kpi label={tx("Approved")} value={stats.approved} hint={tx("Sent to requests")} />
          <Kpi label={tx("Rejected")} value={stats.rejected} />
        </>
      }
    >
      <p
        role="note"
        className="flex items-start gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground"
      >
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        {tx(
          "Suggestions are drafts. Nothing reaches the radar until an admin approves it, which opens a normal request with the standard approvals (including Cybersecurity for Adopt).",
        )}
        {!isAdmin && ` ${tx("You can read suggestions; decisions are made by admins.")}`}
      </p>
      {loadError && <ErrorState message={tl(loadError)} onRetry={() => void load()} />}

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="h-auto max-w-full flex-wrap">
          <TabsTrigger value="candidate">
            {tx("New technologies")} ({stats.candidates})
          </TabsTrigger>
          <TabsTrigger value="move">
            {tx("Suggested moves")} ({stats.moves})
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <FilterToolbar
        value={filter}
        onChange={setFilter}
        quadrants={quadrants}
        placeholder={tx("Search suggestions")}
        extra={
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            {tx("Sort")}
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="h-10 rounded-md border border-input bg-background px-2 text-foreground"
            >
              <option value="newest">{tx("Newest first")}</option>
              <option value="name">{tx("Name")}</option>
              <option value="ring">{tx("Proposed ring")}</option>
            </select>
          </label>
        }
      />

      {!shown.length ? (
        <EmptyState
          icon={Sparkles}
          title={
            entries.some((e) => e.kind === tab)
              ? tx("No suggestions match these filters")
              : tab === "candidate"
                ? tx("No new technology suggestions yet")
                : tx("No suggested moves yet")
          }
          body={
            entries.some((e) => e.kind === tab)
              ? tx("Clear the filters to see every suggestion.")
              : isAdmin
                ? tx("Use Run now to generate this month's suggestions.")
                : tx("Suggestions appear here after the next monthly run.")
          }
          action={
            entries.some((e) => e.kind === tab) ? (
              <Button variant="outline" size="sm" onClick={() => setFilter(EMPTY_FILTER)}>
                {tx("Clear filters")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((e) => (
            <SuggestionCard
              key={`${e.row.id}:${e.key}`}
              entry={e}
              quadrant={quadrantOf(e)}
              isAdmin={isAdmin}
              canRequest={features.allowed("requests")}
              onApprove={() =>
                e.kind === "candidate"
                  ? setEditCandidate({ row: e.row, c: e.c })
                  : setEditMove({ row: e.row, r: e.r })
              }
              onReject={() => void dismiss(e.row, e.key)}
            />
          ))}
        </ul>
      )}

      {editCandidate && (
        <CandidateDialog
          row={editCandidate.row}
          candidate={editCandidate.c}
          onClose={() => setEditCandidate(null)}
          onApprove={async (values) => {
            const r = await approveCandidate({
              data: {
                suggestionId: editCandidate.row.id,
                key: candidateKey(editCandidate.c),
                ...values,
              },
            });
            if (r.ok) {
              toast.success(tx("Request created in the requests flow"));
              setEditCandidate(null);
              await load();
            } else toast.error(tl(r.error));
          }}
        />
      )}
      {editMove && (
        <MoveDialog
          review={editMove.r}
          onClose={() => setEditMove(null)}
          onApprove={async (values) => {
            const r = await approveMove({
              data: {
                suggestionId: editMove.row.id,
                key: reviewKey(editMove.r),
                itemId: editMove.r.ref,
                ...values,
              },
            });
            if (r.ok) {
              toast.success(tx("Move request created in the requests flow"));
              setEditMove(null);
              await load();
              return true;
            }
            toast.error(tl(r.error));
            return false;
          }}
        />
      )}
    </AnalyzePage>
  );
}

function SuggestionCard({
  entry: e,
  quadrant,
  isAdmin,
  canRequest,
  onApprove,
  onReject,
}: {
  entry: SuggestEntry;
  quadrant: string;
  isAdmin: boolean;
  canRequest: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const label = useCategoryLabel();
  const { tx, tl } = useI18n();
  const reason = e.kind === "candidate" ? e.c.reason : e.r.reason;
  const source = e.kind === "candidate" ? e.c.source : e.r.source;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-sm shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {e.kind === "candidate" ? (
            <p className="font-semibold text-foreground">{e.c.name}</p>
          ) : (
            <Link
              to="/tech/$itemId"
              params={{ itemId: e.r.ref }}
              className="font-semibold text-primary underline-offset-2 hover:underline"
            >
              {e.r.name}
            </Link>
          )}
          <p className="text-xs text-muted-foreground">
            {quadrant ? label(quadrant) : tx("Quadrant not set")} · {e.row.period}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {e.kind === "move" && (
            <>
              <RingPill ring={e.r.current} />
              <ArrowRight className="size-3.5 text-muted-foreground" aria-label={tx("to")} />
            </>
          )}
          <RingPill ring={e.kind === "candidate" ? e.c.ring : e.r.suggested} />
          {e.kind === "candidate" && e.c.maturity && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">
              {tl(e.c.maturity.charAt(0).toUpperCase() + e.c.maturity.slice(1))}
            </span>
          )}
          {e.kind === "move" && e.r.suggested === "hold" && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">
              {tx("retire")}
            </span>
          )}
        </div>
      </div>
      <p className="text-foreground">{reason}</p>
      <p className="text-xs text-muted-foreground">
        {tx("Basis:")} {source}
      </p>
      {e.kind === "move" && <MoveRecommendationDetails review={e.r} />}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        {e.decision ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${e.decision === "accepted" ? "border-primary text-foreground" : "border-border text-muted-foreground"}`}
          >
            {e.decision === "accepted" ? (
              <Check className="size-3" aria-hidden="true" />
            ) : (
              <X className="size-3" aria-hidden="true" />
            )}
            {e.decision === "accepted" ? tx("Approved") : tx("Rejected")}
          </span>
        ) : isAdmin ? (
          <>
            <Button size="sm" disabled={!canRequest} onClick={onApprove}>
              {tx("Review & approve")}
            </Button>
            <Button size="sm" variant="outline" onClick={onReject}>
              {tx("Reject")}
            </Button>
          </>
        ) : (
          <span className="text-xs text-muted-foreground">{tx("Awaiting an admin decision")}</span>
        )}
      </div>
    </li>
  );
}

function CandidateDialog({
  candidate,
  onClose,
  onApprove,
}: {
  row: SuggestRow;
  candidate: Candidate;
  onClose: () => void;
  onApprove: (v: {
    name: string;
    quadrant: string;
    ring: RingId;
    reason: string;
    description: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState(candidate.name);
  const [quadrant, setQuadrant] = useState(candidate.quadrant);
  const [ring, setRing] = useState<RingId>(candidate.ring);
  const [reason, setReason] = useState(candidate.reason);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const { t, tx } = useI18n();
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tx("Approve candidate")}
    >
      <div className="w-full max-w-lg space-y-3 rounded-lg border border-border bg-card p-5">
        <h3 className="text-base font-semibold">{tx("Approve candidate (editable)")}</h3>
        <label className="block text-sm">
          {tx("Name")}
          <input
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          {t("quadrant")}
          <input
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2"
            value={quadrant}
            onChange={(e) => setQuadrant(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          {t("ring")}
          <select
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2"
            value={ring}
            onChange={(e) => setRing(e.target.value as RingId)}
          >
            {RINGS.map((r) => (
              <option key={r} value={r}>
                {t(`ring.${r}` as never)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {tx("Description")}
          <textarea
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={tx("What is this technology?")}
          />
        </label>
        <label className="block text-sm">
          {tx("Reason")}
          <textarea
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={onClose}>
            {tx("Cancel")}
          </Button>
          <Button
            disabled={busy || !name.trim() || !quadrant.trim() || !reason.trim()}
            onClick={() => {
              setBusy(true);
              void onApprove({
                name: name.trim(),
                quadrant: quadrant.trim(),
                ring,
                reason: reason.trim(),
                description: description.trim(),
              }).finally(() => setBusy(false));
            }}
          >
            {busy ? "…" : tx("Approve & create request")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function MoveDialog({
  review,
  onClose,
  onApprove,
}: {
  review: RingReview;
  onClose: () => void;
  onApprove: (v: { ring: RingId; reason: string }) => Promise<boolean>;
}) {
  const [ring, setRing] = useState<RingId>(review.suggested);
  const explained = useMoveExplanation(review).data;
  const stored = parseMoveDetails(review.details);
  // Kept in this tab while written, so closing the dialog or reloading does not lose the reason.
  const [reason, setReason, clearReason] = useStoredText(
    `move-reason:${review.ref}:${review.suggested}`,
    () =>
      composeMoveReason({
        why: [review.reason, explained?.why].filter(Boolean).join(" "),
        evidence: [explained?.evidence ?? stored?.evidence, `Basis: ${review.source}.`]
          .filter(Boolean)
          .join(" "),
        impact: [explained?.impact ?? stored?.impact, explained?.risks ?? stored?.risks]
          .filter(Boolean)
          .join(" Risks: "),
      }),
  );
  const reasonProblem = moveReasonError(reason);
  const [busy, setBusy] = useState(false);
  const { t, tx } = useI18n();
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={tx("Approve move")}
    >
      <div className="max-h-[90dvh] w-full max-w-lg space-y-3 overflow-y-auto rounded-lg border border-border bg-card p-5">
        <h3 className="text-base font-semibold">
          {tx("Approve move for {name}", { name: review.name })}
        </h3>
        <p className="text-sm text-muted-foreground">
          {tx("Current ring")}: {t(`ring.${review.current}` as never)}
        </p>
        <label className="block text-sm">
          {tx("New ring")}
          <select
            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2"
            value={ring}
            onChange={(e) => setRing(e.target.value as RingId)}
          >
            {RINGS.map((r) => (
              <option key={r} value={r}>
                {t(`ring.${r}` as never)}
              </option>
            ))}
          </select>
        </label>
        <MoveReasonFields
          value={reason}
          onChange={setReason}
          itemId={review.ref}
          toRing={ring}
          error={reasonProblem ? reasonProblem : undefined}
        />
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" onClick={onClose}>
            {tx("Cancel")}
          </Button>
          <Button
            disabled={busy || !!reasonProblem}
            onClick={() => {
              setBusy(true);
              void onApprove({ ring, reason: reason.trim() })
                .then((ok) => ok && clearReason())
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "…" : tx("Approve & create request")}
          </Button>
        </div>
      </div>
    </div>
  );
}
