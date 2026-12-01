import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  FileText,
  FileUp,
  Paperclip,
  PenLine,
  Gavel,
  HelpCircle,
  MessageSquare,
  Pencil,
  PencilLine,
  Rocket,
  Send,
  Undo2,
  UserRound,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RingPill } from "@/components/analyze/AnalyzePage";
import { RequestAiAdvice } from "@/components/RequestAiAdvice";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { RINGS, type RingId } from "@/lib/radar-types";
import { actOnRequest } from "@/lib/governance.functions";
import { replyTechnologyRequest } from "@/lib/technology-requests.functions";
import {
  decideRequest,
  getRequestCommittee,
  sendRequestToCommittee,
  withdrawRequest,
} from "@/lib/requests.functions";
import { ATTACHMENT_ACCEPT } from "@/lib/governance";
import {
  CHANGEABLE,
  MISSING_INFO_OPTIONS,
  changedFields,
  latestReturn,
  EDIT_FIELDS,
  LONG_MAX,
  buildTimeline,
  decisionReasonError,
  displayStatus,
  draftFromRequest,
  isOpen,
  kindTitle,
  radarImpact,
  type EditField,
  type TimelineEvent,
} from "@/lib/requests";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { AttachmentList, StatusBadge } from "./RequestBits";
import { STATUS_TONE, type RqTone } from "./request-ui";
import { RequestTracker } from "./RequestTracker";
import { RequestImpact } from "./RequestImpact";
import { RequestBeforeAfter } from "./RequestBeforeAfter";
import { RequestTriageCard } from "@/components/ai-tools/WorkAiCards";
import { AskArchyMenu } from "@/components/AskArchyMenu";
import { AdoptClearancePanel } from "@/components/AdoptClearancePanel";
import { useAdoptClearance } from "@/components/use-adopt-clearance";
import { requestQuestions } from "@/lib/assistant-prompt";
import { archyReact } from "@/components/archy/archy-greeting";
import { useRequestSla } from "./use-request-sla";
import { KIND_ICON, fieldClass, uploadAttachment } from "./request-ui";
import { NewRequestWizard } from "./NewRequestWizard";
import { useI18n } from "@/lib/i18n";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ACTIVITY_TABS, decisionLog, eventsForTab } from "@/lib/request-activity";
import { useRequestsLayout } from "./use-requests-layout";
import { RequestComments } from "./RequestComments";
import { RequestDraftCheck } from "@/components/ai-tools/RequestDraftCheck";
import { AdviceFill } from "@/components/ai-tools/AdviceFill";
import { GOV_STATUS_LABEL, OUTCOME_LABEL } from "@/lib/gov";

const errMsg = (e: unknown, fallback: string) =>
  e instanceof Error && e.message && !/fetch|network/i.test(e.message) ? e.message : fallback;

/** Everything about one request: summary, committee progress, one timeline + conversation, files and allowed actions. */
export function RequestDetail({
  request: r,
  existing,
  asPage = false,
}: {
  request: TechnologyRequest;
  existing: TechnologyRequest[];
  /** On its own page the request name is the page's main heading (h1). */
  asPage?: boolean;
}) {
  const Title = asPage ? "h1" : "h2";
  const { user, isAdmin } = useAuth();
  const { t, tx, tl, fmtDate } = useI18n();
  const qLabel = useCategoryLabel();
  const qc = useQueryClient();
  const own = r.user_id === user?.id;
  const status = displayStatus(r);
  const open = isOpen(r);
  const [editing, setEditing] = useState(false);
  const Icon = KIND_ICON[r.kind];
  const p = r.payload as TechnologyRequest["payload"] & { changes?: Record<string, string> };
  const refresh = () => qc.invalidateQueries({ queryKey: ["technology-requests"] });
  const sla = useRequestSla();

  const tone = STATUS_TONE[status];
  return (
    <article className="@container space-y-5" aria-labelledby={`req-${r.id}`}>
      <header
        data-rq={tone}
        className="rq-wash rq-edge rq-rise relative rounded-3xl border border-border p-4 ps-5 shadow-sm sm:p-6 sm:ps-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3 sm:gap-4">
            <span className="rq-chip grid size-12 shrink-0 place-items-center rounded-2xl sm:size-14">
              <Icon className="size-6 sm:size-7" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {tl(kindTitle(r.kind))}
              </p>
              <Title
                id={`req-${r.id}`}
                className="font-display text-2xl leading-tight font-semibold [overflow-wrap:anywhere] sm:text-3xl"
              >
                {p.name}
              </Title>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <UserRound className="size-3.5" aria-hidden="true" />
                  {tx("Sent {date} by {name}", {
                    date: fmtDate(r.created_at),
                    name: p.requesterName,
                  })}
                </span>
                {p.department && (
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="size-3.5" aria-hidden="true" />
                    {p.department}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AskArchyMenu questions={requestQuestions(p.name, r.kind)} />
            <StatusBadge status={status} size="lg" />
          </div>
        </div>
        {(r.kind === "add" || r.kind === "move") && p.ring && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card/80 px-3 py-2 text-sm">
            <span className="text-xs font-medium text-muted-foreground">{t("ring")}</span>
            {p.fromRing && (
              <>
                <RingPill ring={p.fromRing as RingId} />
                <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
                <span className="sr-only">{tx("to")}</span>
              </>
            )}
            <RingPill ring={p.ring} />
            <span className="text-muted-foreground">· {qLabel(p.quadrant)}</span>
          </div>
        )}
      </header>

      <RequestTracker r={r} sla={sla} />

      <div className="grid items-start gap-5 @5xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          {r.item_id && r.kind !== "add" && <RequestImpact itemId={r.item_id} />}
          {(r.kind === "add" || r.kind === "move") && r.payload.ring === "adopt" && open && (
            <AdoptClearancePanel requestId={r.id} />
          )}

          {status === "needs_info" && <ReturnedBanner request={r} own={own} />}

          <section
            aria-labelledby={`sum-${r.id}`}
            className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
          >
            <h3 id={`sum-${r.id}`} className="flex items-center gap-2 font-display font-semibold">
              <FileText className="size-4 text-primary" aria-hidden="true" />
              {tx("Request summary")}
            </h3>
            <dl className="grid gap-x-4 gap-y-3 text-sm @lg:grid-cols-[10rem_1fr]">
              {(r.kind === "add" || r.kind === "move") && (
                <>
                  <dt className="text-xs font-medium text-muted-foreground @lg:text-sm">
                    {tx("Description")}
                  </dt>
                  <dd className="whitespace-pre-wrap">{p.description}</dd>
                  <dt className="text-xs font-medium text-muted-foreground @lg:text-sm">
                    {tx("Use at the company")}
                  </dt>
                  <dd className="whitespace-pre-wrap">{p.opportunities}</dd>
                </>
              )}
              {r.kind === "edit" &&
                Object.entries(p.changes ?? {}).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-xs font-medium text-muted-foreground @lg:text-sm">
                      {EDIT_FIELDS[k as EditField]
                        ? tx("New: {field}", { field: tl(EDIT_FIELDS[k as EditField]) })
                        : k}
                    </dt>
                    <dd className="whitespace-pre-wrap">{v}</dd>
                  </div>
                ))}
              <dt className="text-xs font-medium text-muted-foreground @lg:text-sm">
                {tx("Reason")}
              </dt>
              <dd className="whitespace-pre-wrap">{p.reason}</dd>
            </dl>
          </section>

          {own && open && (
            <div className="flex flex-wrap gap-2 rounded-2xl border border-dashed border-border bg-muted/30 p-3">
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil className="size-4" /> {tx("Edit request")}
              </Button>
              <WithdrawButton request={r} onDone={refresh} />
            </div>
          )}

          {isAdmin && !r.published_at && <RequestBeforeAfter request={r} />}
          {isAdmin && open && <RequestTriageCard id={r.id} />}
          {isAdmin && <AdminDecisionPanel request={r} />}

          <CommitteeStatus id={r.id} />

          <section
            aria-labelledby={`tl-${r.id}`}
            className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
          >
            <h3 id={`tl-${r.id}`} className="flex items-center gap-2 font-display font-semibold">
              <MessageSquare className="size-4 text-primary" aria-hidden="true" />
              {tx("Timeline & conversation")}
            </h3>
            <Activity request={r} own={own} isAdmin={isAdmin} />
            {(own || isAdmin) && status !== "withdrawn" && <Composer request={r} own={own} />}
          </section>

          <RequestComments requestId={r.id} />

          {(r.kind === "add" || r.kind === "move") && isAdmin && (
            <RequestAiAdvice request={r} review />
          )}
        </div>

        <aside
          className="min-w-0 space-y-5 @5xl:sticky @5xl:top-20"
          aria-label={tx("Request facts")}
        >
          <dl className="grid gap-3 rounded-2xl border border-border bg-card p-4 text-sm shadow-sm">
            <Fact icon={PenLine} label={tx("Type")} value={tl(kindTitle(r.kind))} />
            <Fact icon={UserRound} label={tx("Requester")} value={p.requesterName} />
            {p.department && (
              <Fact icon={Building2} label={tx("Department")} value={p.department} />
            )}
            <Fact
              icon={CalendarDays}
              label={tx("Sent")}
              value={fmtDate(r.created_at, { dateStyle: "medium" })}
            />
            {r.updated_at && (
              <Fact
                icon={CalendarDays}
                label={tx("Last update")}
                value={fmtDate(r.updated_at, { dateStyle: "medium" })}
              />
            )}
          </dl>

          <section
            aria-labelledby={`files-${r.id}`}
            className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <h3 id={`files-${r.id}`} className="flex items-center gap-2 font-display font-semibold">
              <Paperclip className="size-4 text-primary" aria-hidden="true" />
              {tx("Attachments")}
            </h3>
            <AttachmentList id={r.id} />
            {(own || isAdmin) && status !== "withdrawn" && <AddFile id={r.id} />}
          </section>
        </aside>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tx("Edit request")}</DialogTitle>
            <DialogDescription>
              {tx("Changes go back to the reviewer; earlier history stays visible.")}
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <NewRequestWizard
              existing={existing}
              editing={{ request: r, draft: draftFromRequest(r) }}
              onDone={() => setEditing(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </article>
  );
}

function Fact({ icon: I, label, value }: { icon: typeof FileText; label: string; value: string }) {
  return (
    <div className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3">
      <dt className="contents">
        <span className="row-span-2 grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground">
          <I className="size-4" aria-hidden="true" />
        </span>
        <span className="text-xs text-muted-foreground">{label}</span>
      </dt>
      <dd className="col-start-2 font-medium [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

/** Timeline in the chosen layout (one list or tabs), plus the admin decision log when switched on. */
function Activity({
  request: r,
  own,
  isAdmin,
}: {
  request: TechnologyRequest;
  own: boolean;
  isAdmin: boolean;
}) {
  const layout = useRequestsLayout();
  const { tx, tl, fmtDate } = useI18n();
  const events = buildTimeline(r);
  const log = isAdmin && layout.decisionLog ? decisionLog(events) : [];
  return (
    <>
      {layout.activity === "tabs" ? (
        <Tabs defaultValue="all">
          <TabsList className="h-auto flex-wrap">
            {ACTIVITY_TABS.map((t) => (
              <TabsTrigger key={t.id} value={t.id}>
                {tl(t.title)}{" "}
                <span className="ms-1 text-xs text-muted-foreground tabular-nums">
                  {eventsForTab(events, t.id).length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
          {ACTIVITY_TABS.map((t) => {
            const list = eventsForTab(events, t.id);
            return (
              <TabsContent key={t.id} value={t.id} className="pt-3">
                {list.length ? (
                  <Timeline events={list} own={own} />
                ) : (
                  <p className="text-sm text-muted-foreground">{tx("Nothing here yet.")}</p>
                )}
              </TabsContent>
            );
          })}
        </Tabs>
      ) : (
        <Timeline events={events} own={own} />
      )}
      {isAdmin && layout.decisionLog && (
        <div
          className="overflow-x-auto rounded-xl border border-border bg-background focus-visible:outline-2 focus-visible:outline-primary"
          role="region"
          aria-label={tx("Decision log")}
          tabIndex={0}
        >
          <table className="table-stack w-full text-sm sm:min-w-[32rem]">
            <caption className="px-3 pt-3 text-start text-sm font-semibold">
              {tx("Decision log")}
            </caption>
            <thead>
              <tr className="text-start text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {tx("When")}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {tx("Action")}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {tx("Note")}
                </th>
              </tr>
            </thead>
            <tbody>
              {log.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-3 py-3 text-muted-foreground">
                    {tx("No reviewer decisions yet.")}
                  </td>
                </tr>
              ) : (
                log.map((e, i) => (
                  <tr key={`${e.date}-${i}`} className="border-t border-border align-top">
                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                      {fmtDate(e.date, { dateStyle: "medium", timeStyle: "short" })}
                    </td>
                    <td className="px-3 py-2 font-medium">{tl(e.title)}</td>
                    <td className="px-3 py-2 [overflow-wrap:anywhere] text-muted-foreground">
                      {e.body ? (e.body.length > 160 ? `${e.body.slice(0, 160)}…` : e.body) : "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Hue per timeline entry: what happened, not who wrote it. */
function eventTone(e: TimelineEvent): RqTone {
  switch (e.kind) {
    case "decision":
      return e.tone === "good" ? "approved" : e.tone === "bad" ? "rejected" : "decided";
    case "applied":
      return "applied";
    case "needs_info":
      return "info";
    case "committee":
      return "committee";
    case "submitted":
    case "edited":
      return "submitted";
    case "reply":
      return "review";
    default:
      return "neutral";
  }
}

function Timeline({ events, own }: { events: TimelineEvent[]; own: boolean }) {
  const { tx, tl, fmtDate } = useI18n();
  const icon = (e: TimelineEvent) =>
    e.kind === "decision"
      ? e.tone === "good"
        ? CheckCircle2
        : XCircle
      : e.kind === "applied"
        ? Rocket
        : e.kind === "needs_info"
          ? HelpCircle
          : e.kind === "committee"
            ? Users
            : e.kind === "withdrawn"
              ? Undo2
              : e.kind === "attachment"
                ? FileUp
                : e.kind === "submitted"
                  ? Send
                  : MessageSquare;
  return (
    <ol className="relative space-y-4">
      {events.map((e, i) => {
        const I = icon(e);
        const mine = (e.who === "requester") === own;
        const milestone = e.kind !== "message" && e.kind !== "reply" && e.kind !== "attachment";
        return (
          <li
            key={`${e.date}-${i}`}
            data-rq={eventTone(e)}
            className="rq-rise relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3"
            style={{ ["--i" as string]: i }}
          >
            {i < events.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute start-[1.07rem] top-10 -bottom-4 w-0.5 bg-border"
              />
            )}
            <span
              aria-hidden="true"
              className={`relative z-10 grid size-9 place-items-center rounded-full ${
                milestone ? "bg-[var(--rq)] text-[var(--rq-ink-on-solid)] shadow-sm" : "rq-chip"
              }`}
            >
              <I className="size-4" />
            </span>
            <div className="min-w-0 pt-1">
              <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                {tl(e.title)}
                <span className="text-xs font-normal text-muted-foreground">
                  {e.who === "reviewer" ? tx("Reviewer") : mine ? tx("You") : tx("Requester")} ·{" "}
                  {fmtDate(e.date, { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </p>
              {e.body && e.kind !== "submitted" && (
                <p
                  className={`mt-1.5 rounded-2xl border p-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere] ${
                    milestone
                      ? "rq-badge"
                      : mine
                        ? "rounded-tl-sm border-primary/25 bg-primary/5"
                        : "rounded-tl-sm border-border bg-muted/50"
                  }`}
                >
                  {e.body}
                </p>
              )}
              {e.missing && (
                <ul data-rq="info" className="rq-badge mt-1.5 space-y-1 rounded-xl p-3 text-sm">
                  {e.missing.map((m) => (
                    <li key={m} className="flex items-start gap-2">
                      <HelpCircle className="rq-text mt-0.5 size-3.5 shrink-0" aria-hidden />
                      {tl(m)}
                    </li>
                  ))}
                </ul>
              )}
              {e.changes && <ChangeList changes={e.changes} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Composer({ request: r, own }: { request: TechnologyRequest; own: boolean }) {
  const act = useServerFn(actOnRequest);
  const reply = useServerFn(replyTechnologyRequest);
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const answering = own && r.status === "needs_info";
  const { tx, tl } = useI18n();
  const send = async () => {
    setBusy(true);
    setError("");
    try {
      if (answering) await reply({ data: { id: r.id, message: text } });
      else
        await act({
          data: {
            id: r.id,
            action: "comment",
            reason: text,
            expectedRevision: null,
            assignee: null,
            financial: null,
          },
        });
      setText("");
      await qc.invalidateQueries({ queryKey: ["technology-requests"] });
    } catch (e) {
      setError(tl(errMsg(e, "Could not send. Your message is kept.")));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className={`space-y-2 rounded-2xl border p-3 ${answering ? "border-[color-mix(in_oklab,var(--rq-info)_60%,var(--border))] bg-[color-mix(in_oklab,var(--rq-info)_8%,var(--card))]" : "border-border bg-muted/30"}`}
    >
      <label className="block text-sm font-medium">
        {answering ? tx("Your answer") : tx("Write a message")}
        <textarea
          className={`${fieldClass} min-h-20`}
          maxLength={LONG_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          {tx("Type @name to notify someone who can open this request.")}
        </span>
      </label>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs tabular-nums text-muted-foreground">
          {text.length}/{LONG_MAX}
        </span>
        <Button disabled={busy || !text.trim()} onClick={() => void send()}>
          <Send className="size-4" /> {answering ? tx("Send & resubmit") : tx("Send")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function AddFile({ id }: { id: string }) {
  const act = useServerFn(actOnRequest);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { tx, tl } = useI18n();
  return (
    <label
      className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border px-3 text-sm font-medium text-primary hover:border-primary/50 hover:bg-primary/5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary ${busy ? "opacity-60" : ""}`}
    >
      <FileUp className="size-4" aria-hidden="true" /> {busy ? tx("Uploading…") : tx("Add a file")}
      <input
        type="file"
        accept={ATTACHMENT_ACCEPT}
        className="sr-only"
        disabled={busy}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          try {
            await uploadAttachment(id, f, (name) =>
              act({
                data: {
                  id,
                  action: "attach",
                  reason: name,
                  expectedRevision: null,
                  assignee: null,
                  financial: null,
                },
              }),
            );
            toast.success(tx("File added."));
            await qc.invalidateQueries({ queryKey: ["request-files", id] });
            await qc.invalidateQueries({ queryKey: ["technology-requests"] });
          } catch (err) {
            toast.error(tl(errMsg(err, "Could not add the file.")));
          } finally {
            setBusy(false);
          }
        }}
      />
    </label>
  );
}

function WithdrawButton({
  request: r,
  onDone,
}: {
  request: TechnologyRequest;
  onDone: () => void;
}) {
  const withdraw = useServerFn(withdrawRequest);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { tx, tl } = useI18n();
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Undo2 className="size-4" /> {tx("Withdraw")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tx("Withdraw this request?")}</DialogTitle>
            <DialogDescription>
              {tx(
                "The reviewer stops working on it. This cannot be undone — you can send a new request later.",
              )}
            </DialogDescription>
          </DialogHeader>
          <label className="block text-sm font-medium">
            {tx("Reason (required)")}
            <textarea
              className={`${fieldClass} min-h-20`}
              maxLength={LONG_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {tx("Keep request")}
            </Button>
            <Button
              variant="destructive"
              disabled={busy || !reason.trim()}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await withdraw({ data: { id: r.id, reason, revision: r.revision } });
                  toast.success(tx("Request withdrawn."));
                  setOpen(false);
                  onDone();
                } catch (e) {
                  setError(tl(errMsg(e, "Could not withdraw.")));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {tx("Withdraw request")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CommitteeStatus({ id }: { id: string }) {
  const load = useServerFn(getRequestCommittee);
  const q = useQuery({
    queryKey: ["request-committee", id],
    queryFn: () => load({ data: { id } }),
  });
  const { tx, tl, fmtDate } = useI18n();
  if (!q.data?.length) return null;
  return (
    <section
      aria-label={tx("Governance committee")}
      data-rq="committee"
      className="rq-edge rq-wash space-y-2 rounded-2xl border border-border p-4 ps-5 shadow-sm"
    >
      <h3 className="flex items-center gap-2 font-display font-semibold">
        <span className="rq-chip grid size-8 place-items-center rounded-lg">
          <Users className="size-4" aria-hidden="true" />
        </span>
        {tx("Governance committee")}
      </h3>
      <ul className="space-y-2 text-sm">
        {q.data.map((c) => (
          <li key={c.ref}>
            <p>
              <span className="font-medium">GOV-{c.ref}</span> ·{" "}
              {tl(GOV_STATUS_LABEL[c.status] ?? c.status)}
              {c.meetingTitle && (
                <>
                  {" "}
                  · {c.meetingTitle}
                  {c.meetsAt && <> · {fmtDate(c.meetsAt)}</>}
                </>
              )}
            </p>
            <p className="text-muted-foreground">
              {c.outcome
                ? `${tx("Committee decision: {outcome}", { outcome: tl(OUTCOME_LABEL[c.outcome] ?? c.outcome) })}${c.decidedAt ? ` (${fmtDate(c.decidedAt)})` : ""}${c.appliedAt ? ` · ${tx("applied to the radar")}` : ""}`
                : tx("With the committee — waiting for a decision.")}
            </p>
            {c.rationale && <p className="mt-1 whitespace-pre-wrap">{c.rationale}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Admin decisions: reason always required, radar impact previewed before confirming. */
type Choice = "approve" | "approve_changes" | "needs_info" | "reject" | "committee" | "publish";
const CHOICE_META: Record<
  Choice,
  { label: string; line: string; icon: typeof Gavel; tone: "good" | "warn" | "bad" | "neutral" }
> = {
  approve: {
    label: "Approve",
    line: "Accept the request as it was sent.",
    icon: CheckCircle2,
    tone: "good",
  },
  approve_changes: {
    label: "Approve with changes",
    line: "Adjust the ring, section, name or description, then approve.",
    icon: PencilLine,
    tone: "good",
  },
  needs_info: {
    label: "Return to requester",
    line: "Send it back and list the information that is missing.",
    icon: Undo2,
    tone: "warn",
  },
  reject: {
    label: "Reject",
    line: "Decline the request and explain why.",
    icon: XCircle,
    tone: "bad",
  },
  committee: {
    label: "Send to committee",
    line: "Let the governance committee decide.",
    icon: Users,
    tone: "neutral",
  },
  publish: {
    label: "Apply to radar",
    line: "Make the approved change on the radar now.",
    icon: Rocket,
    tone: "good",
  },
};
/** Decision tiles each take their own hue, matching the status they lead to. */
const CHOICE_TONE: Record<Choice, RqTone> = {
  approve: "approved",
  approve_changes: "decided",
  needs_info: "info",
  reject: "rejected",
  committee: "committee",
  publish: "applied",
};

function AdminDecisionPanel({ request: r }: { request: TechnologyRequest }) {
  const qLabel = useCategoryLabel();
  const { categories } = useRadarStore();
  const { t, tx, tl } = useI18n();
  const act = useServerFn(actOnRequest);
  const decide = useServerFn(decideRequest);
  const send = useServerFn(sendRequestToCommittee);
  const committee = useFeature("governance_committee");
  const qc = useQueryClient();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [reason, setReason] = useState("");
  const [edits, setEdits] = useState<
    Partial<Record<"name" | "ring" | "quadrant" | "description", string>>
  >({});
  const [missing, setMissing] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wantsAdopt =
    (r.kind === "add" || r.kind === "move") &&
    (r.payload.ring === "adopt" || edits.ring === "adopt");
  const reqClear = useAdoptClearance({ requestId: r.id }, wantsAdopt);
  const itemClear = useAdoptClearance({ itemId: r.item_id ?? "" }, wantsAdopt && !!r.item_id);
  const cleared = !!(reqClear.data?.clearance || itemClear.data?.clearance);
  const decidable = r.status === "pending" || r.status === "needs_info";
  const publishable = r.status === "approved" && !r.published_at;
  if (!decidable && !publishable) return null;
  const changeable = CHANGEABLE[r.kind] ?? [];
  const options: Choice[] = decidable
    ? [
        "approve",
        ...(changeable.length ? (["approve_changes"] as Choice[]) : []),
        ...(r.status === "pending" ? (["needs_info"] as Choice[]) : []),
        "reject",
        ...(committee.allowed ? (["committee"] as Choice[]) : []),
      ]
    : ["publish"];
  const meta = choice ? CHOICE_META[choice] : null;
  const changes = changedFields(r, edits);
  const reasonRequired = choice === "reject" || choice === "committee" || choice === "publish";
  const problem = !choice
    ? ""
    : wantsAdopt &&
        !cleared &&
        (choice === "approve" || choice === "approve_changes" || choice === "publish")
      ? tx(
          "Cybersecurity clearance is required before this can go to Adopt. A Cybersecurity approver must clear it on this request first.",
        )
      : reasonRequired
        ? decisionReasonError(reason)
          ? tx("A reason is required.")
          : ""
        : choice === "approve_changes" && !Object.keys(changes).length
          ? tx("Change at least one field.")
          : choice === "needs_info" && !missing.length && !reason.trim()
            ? tx("Pick what is missing or write a note.")
            : reason.trim().length > LONG_MAX
              ? tx("The note is too long.")
              : "";
  const start = (c: Choice) => {
    setChoice(c);
    setError("");
    setReason("");
    setMissing([]);
    setCustom("");
    setEdits({
      name: r.payload.name,
      ring: r.payload.ring,
      quadrant: r.payload.quadrant,
      description: r.payload.description,
    });
  };
  const confirm = async () => {
    if (!choice || problem) return;
    setBusy(true);
    setError("");
    try {
      if (choice === "committee") await send({ data: { id: r.id, reason } });
      else if (choice === "approve_changes")
        await decide({
          data: { action: "approve_changes", id: r.id, revision: r.revision, reason, changes },
        });
      else if (choice === "needs_info")
        await decide({
          data: { action: "needs_info", id: r.id, revision: r.revision, reason, missing },
        });
      else
        await act({
          data: {
            id: r.id,
            action: choice,
            reason,
            expectedRevision: r.revision,
            assignee: null,
            financial: null,
          },
        });
      toast.success(tx("{action} — done.", { action: tl(meta!.label) }));
      if (choice === "approve" || choice === "approve_changes") archyReact("Hop");
      setChoice(null);
      await qc.invalidateQueries({ queryKey: ["technology-requests"] });
      await qc.invalidateQueries({ queryKey: ["request-committee", r.id] });
    } catch (e) {
      setError(tl(errMsg(e, "Could not save the decision.")));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (m: string) =>
    setMissing((all) => (all.includes(m) ? all.filter((x) => x !== m) : [...all, m]));
  return (
    <section
      aria-labelledby={`decide-${r.id}`}
      className="rq-hero space-y-4 rounded-2xl border-2 border-primary/30 p-4 shadow-md sm:p-5"
    >
      <div>
        <h3
          id={`decide-${r.id}`}
          className="flex items-center gap-2 font-display text-lg font-semibold"
        >
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Gavel className="size-4" aria-hidden="true" />
          </span>
          {tx("Your decision")}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {tx("Every decision is recorded with its reason and the requester is told.")}
        </p>
      </div>
      <div className="grid gap-2 @lg:grid-cols-2">
        {options.map((k) => {
          const m = CHOICE_META[k];
          return (
            <button
              key={k}
              type="button"
              data-rq={CHOICE_TONE[k]}
              onClick={() => start(k)}
              className="rq-lift rq-hover rq-wash flex min-h-16 items-start gap-3 rounded-xl border border-border p-3 text-start focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span className="rq-chip grid size-9 shrink-0 place-items-center rounded-lg">
                <m.icon className="size-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-semibold">{tl(m.label)}</span>
                <span className="block text-xs text-muted-foreground">{tl(m.line)}</span>
              </span>
            </button>
          );
        })}
      </div>
      <Dialog open={!!choice} onOpenChange={(o) => !o && setChoice(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {meta && choice && (
                <span
                  data-rq={CHOICE_TONE[choice]}
                  className="rq-chip grid size-8 shrink-0 place-items-center rounded-lg"
                >
                  <meta.icon className="size-4" aria-hidden />
                </span>
              )}
              {meta && tl(meta.label)}: {r.payload.name}
            </DialogTitle>
            <DialogDescription>
              {choice === "needs_info"
                ? tx("The requester sees this list on the request and can update it.")
                : choice === "committee"
                  ? tx(
                      "The request joins the committee pipeline; the committee's decision appears on this request.",
                    )
                  : choice === "reject"
                    ? tx("The requester is notified. Decisions are recorded permanently.")
                    : tx("Effect on the radar:")}
            </DialogDescription>
          </DialogHeader>

          {(choice === "approve" || choice === "publish") && (
            <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
              {radarImpact(r, qLabel, tx, (ring) => t(`ring.${ring}` as never))}
              {choice === "approve" && (
                <span className="mt-1 block text-xs text-muted-foreground">
                  {tx("Approving does not change the radar yet — use “Apply to radar” afterwards.")}
                </span>
              )}
            </p>
          )}

          {choice === "approve_changes" && (r.kind === "add" || r.kind === "move") && (
            <AdviceFill
              requestId={r.id}
              onApply={(ring, quadrant) =>
                setEdits((e) => ({
                  ...e,
                  ring,
                  ...(r.kind === "add" && quadrant ? { quadrant } : {}),
                }))
              }
            />
          )}
          {choice === "approve_changes" && (
            <div className="space-y-3">
              {changeable.includes("name") && (
                <label className="block text-sm font-medium">
                  {tx("Name")}
                  <input
                    className={fieldClass}
                    maxLength={150}
                    value={edits.name ?? ""}
                    onChange={(e) => setEdits({ ...edits, name: e.target.value })}
                  />
                </label>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {changeable.includes("ring") && (
                  <label className="block text-sm font-medium">
                    {t("ring")}
                    <select
                      className={fieldClass}
                      value={edits.ring ?? ""}
                      onChange={(e) => setEdits({ ...edits, ring: e.target.value })}
                    >
                      {RINGS.map((ring) => (
                        <option key={ring} value={ring}>
                          {t(`ring.${ring}` as never)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {changeable.includes("quadrant") && (
                  <label className="block text-sm font-medium">
                    {tx("Section")}
                    <select
                      className={fieldClass}
                      value={edits.quadrant ?? ""}
                      onChange={(e) => setEdits({ ...edits, quadrant: e.target.value })}
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {qLabel(c.id)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {changeable.includes("description") && (
                <label className="block text-sm font-medium">
                  {tx("Description")}
                  <textarea
                    className={`${fieldClass} min-h-20`}
                    maxLength={LONG_MAX}
                    value={edits.description ?? ""}
                    onChange={(e) => setEdits({ ...edits, description: e.target.value })}
                  />
                </label>
              )}
              {Object.keys(changes).length > 0 && (
                <ChangeList
                  changes={Object.fromEntries(
                    Object.entries(changes).map(([k, v]) => [
                      k,
                      { from: String(r.payload[k as keyof typeof r.payload] ?? ""), to: v },
                    ]),
                  )}
                />
              )}
            </div>
          )}

          {choice === "needs_info" && (
            <RequestDraftCheck
              compact
              draft={{
                kind: r.kind,
                name: r.payload.name,
                quadrant: r.payload.quadrant ?? "",
                ring: r.payload.ring ?? "",
                description: r.payload.description ?? "",
                opportunities: r.payload.opportunities ?? "",
                reason: r.payload.reason ?? "",
                changes: JSON.stringify(
                  (r.payload as { changes?: Record<string, string> }).changes ?? {},
                ),
              }}
              onMissing={(items) =>
                setMissing((all) =>
                  [...new Set([...all, ...items.map((m) => m.slice(0, 150))])].slice(0, 15),
                )
              }
            />
          )}
          {choice === "needs_info" && (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">{tx("What is missing?")}</legend>
              <div className="grid gap-1.5">
                {[
                  ...MISSING_INFO_OPTIONS,
                  ...missing.filter(
                    (m) => !(MISSING_INFO_OPTIONS as readonly string[]).includes(m),
                  ),
                ].map((m) => (
                  <label
                    key={m}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm has-[:checked]:border-warning/60 has-[:checked]:bg-warning/5"
                  >
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--primary)]"
                      checked={missing.includes(m)}
                      onChange={() => toggle(m)}
                    />
                    {tl(m)}
                  </label>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  className={`${fieldClass} mt-0`}
                  placeholder={tx("Something else…")}
                  maxLength={150}
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && custom.trim()) {
                      e.preventDefault();
                      if (!missing.includes(custom.trim())) setMissing([...missing, custom.trim()]);
                      setCustom("");
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={!custom.trim()}
                  onClick={() => {
                    if (!missing.includes(custom.trim())) setMissing([...missing, custom.trim()]);
                    setCustom("");
                  }}
                >
                  {tx("Add")}
                </Button>
              </div>
            </fieldset>
          )}

          <label className="block text-sm font-medium">
            {reasonRequired ? tx("Reason (required)") : tx("Note to the requester (optional)")}
            <textarea
              className={`${fieldClass} min-h-20`}
              maxLength={LONG_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {tx("Type @name to notify someone who can open this request.")}
            </span>
          </label>
          {(error || (problem && (reason || (wantsAdopt && !cleared)))) && (
            <p role="alert" className="text-sm text-destructive">
              {error || problem}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setChoice(null)}>
              {tx("Cancel")}
            </Button>
            <Button
              variant={choice === "reject" ? "destructive" : "default"}
              disabled={busy || !!problem}
              title={problem || undefined}
              onClick={() => void confirm()}
            >
              {busy ? tx("Saving…") : meta ? tl(meta.label) : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

const CHANGE_LABEL: Record<string, string> = {
  name: "Name",
  ring: "Ring",
  quadrant: "Section",
  description: "Description",
  rationale: "Rationale",
  whenToUse: "When to use",
  teamsUsing: "Teams using it",
};

/** Before → after for each field a reviewer adjusted. */
function ChangeList({
  changes,
}: {
  changes: Record<string, { from?: string | null; to: string }>;
}) {
  const { tx, tl, t } = useI18n();
  const qLabel = useCategoryLabel();
  const show = (k: string, v: string | null | undefined) =>
    !v ? "—" : k === "ring" ? t(`ring.${v}` as never) : k === "quadrant" ? qLabel(v) : v;
  return (
    <dl className="mt-1.5 space-y-1.5 rounded-xl border border-border bg-muted/30 p-3 text-sm">
      {Object.entries(changes).map(([k, v]) => (
        <div key={k} className="grid gap-1 sm:grid-cols-[7rem_1fr]">
          <dt className="text-muted-foreground">{tl(CHANGE_LABEL[k] ?? k)}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">
            <span className="text-muted-foreground line-through">{show(k, v.from)}</span>{" "}
            <span aria-label={tx("changed to")}>→</span>{" "}
            <span className="font-medium">{show(k, v.to)}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Shown while a request waits on its requester: the reviewer's note and the missing list. */
function ReturnedBanner({ request: r, own }: { request: TechnologyRequest; own: boolean }) {
  const { tx, tl, fmtDate } = useI18n();
  const ret = latestReturn(r);
  return (
    <section
      role="status"
      data-rq="info"
      className="rq-badge rq-edge space-y-2 rounded-2xl p-4 ps-5 text-sm"
    >
      <p className="flex flex-wrap items-center gap-2 font-semibold">
        <Undo2 className="rq-text size-4" aria-hidden />
        {own
          ? tx("Returned to you for more information")
          : tx("Returned to the requester for more information")}
        {ret?.date && (
          <span className="text-xs font-normal text-muted-foreground">{fmtDate(ret.date)}</span>
        )}
      </p>
      {ret && ret.missing.length > 0 && (
        <ul className="space-y-1">
          {ret.missing.map((m) => (
            <li key={m} className="flex items-start gap-2">
              <HelpCircle className="rq-text mt-0.5 size-3.5 shrink-0" aria-hidden />
              {tl(m)}
            </li>
          ))}
        </ul>
      )}
      {ret?.message && <p className="whitespace-pre-wrap text-foreground">{ret.message}</p>}
      {own && (
        <p className="text-muted-foreground">
          {tx("Edit the request or reply below — it goes back to review when you do.")}
        </p>
      )}
    </section>
  );
}
