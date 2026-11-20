import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  FileUp,
  Gavel,
  HelpCircle,
  MessageSquare,
  Pencil,
  Rocket,
  Send,
  Undo2,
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
import { useCategoryLabel } from "@/lib/radar-store";
import type { RingId } from "@/lib/radar-types";
import { actOnRequest } from "@/lib/governance.functions";
import { replyTechnologyRequest } from "@/lib/technology-requests.functions";
import {
  getRequestCommittee,
  listOpenCommitteeMeetings,
  sendRequestToCommittee,
  withdrawRequest,
} from "@/lib/requests.functions";
import { ATTACHMENT_ACCEPT } from "@/lib/governance";
import {
  DECISION_LABEL,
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
  type ReviewDecision,
  type TimelineEvent,
} from "@/lib/requests";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { AttachmentList, StatusBadge } from "./RequestBits";
import { RequestTracker } from "./RequestTracker";
import { useRequestSla } from "./use-request-sla";
import { KIND_ICON, fieldClass, uploadAttachment } from "./request-ui";
import { NewRequestWizard } from "./NewRequestWizard";
import { useI18n } from "@/lib/i18n";

const errMsg = (e: unknown, fallback: string) =>
  e instanceof Error && e.message && !/fetch|network/i.test(e.message) ? e.message : fallback;

/** Everything about one request: summary, committee progress, one timeline + conversation, files and allowed actions. */
export function RequestDetail({
  request: r,
  existing,
}: {
  request: TechnologyRequest;
  existing: TechnologyRequest[];
}) {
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

  return (
    <article className="space-y-5" aria-labelledby={`req-${r.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">{tl(kindTitle(r.kind))}</p>
            <h2 id={`req-${r.id}`} className="text-xl font-semibold [overflow-wrap:anywhere]">
              {p.name}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {tx("Sent {date} by {name}", { date: fmtDate(r.created_at), name: p.requesterName })}{" "}
              · {p.department}
            </p>
          </div>
        </div>
        <StatusBadge status={status} />
      </header>

      <RequestTracker r={r} sla={sla} />

      {own && status === "needs_info" && (
        <p role="status" className="rounded-lg border border-warning/60 bg-warning/10 p-3 text-sm">
          {tx(
            "The reviewer needs more information from you. Reply below — your request goes back to review.",
          )}
        </p>
      )}

      <section
        aria-label={tx("Request summary")}
        className="grid gap-3 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-[10rem_1fr]"
      >
        {(r.kind === "add" || r.kind === "move") && (
          <>
            <span className="text-muted-foreground">{t("ring")}</span>
            <span className="flex flex-wrap items-center gap-2">
              {p.fromRing && (
                <>
                  <RingPill ring={p.fromRing as RingId} /> →
                </>
              )}
              <RingPill ring={p.ring} /> · {qLabel(p.quadrant)}
            </span>
            <span className="text-muted-foreground">{tx("Description")}</span>
            <span className="whitespace-pre-wrap">{p.description}</span>
            <span className="text-muted-foreground">{tx("Use at the company")}</span>
            <span className="whitespace-pre-wrap">{p.opportunities}</span>
          </>
        )}
        {r.kind === "edit" &&
          Object.entries(p.changes ?? {}).map(([k, v]) => (
            <div key={k} className="contents">
              <span className="text-muted-foreground">
                {EDIT_FIELDS[k as EditField]
                  ? tx("New: {field}", { field: tl(EDIT_FIELDS[k as EditField]) })
                  : k}
              </span>
              <span className="whitespace-pre-wrap">{v}</span>
            </div>
          ))}
        <span className="text-muted-foreground">{tx("Reason")}</span>
        <span className="whitespace-pre-wrap">{p.reason}</span>
      </section>

      {own && open && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil className="size-4" /> {tx("Edit request")}
          </Button>
          <WithdrawButton request={r} onDone={refresh} />
        </div>
      )}

      {isAdmin && <AdminDecisionPanel request={r} />}

      <CommitteeStatus id={r.id} />

      <section aria-labelledby={`tl-${r.id}`} className="space-y-3">
        <h3 id={`tl-${r.id}`} className="font-semibold">
          {tx("Timeline & conversation")}
        </h3>
        <Timeline events={buildTimeline(r)} own={own} />
        {(own || isAdmin) && status !== "withdrawn" && <Composer request={r} own={own} />}
      </section>

      <section aria-labelledby={`files-${r.id}`} className="space-y-2">
        <h3 id={`files-${r.id}`} className="font-semibold">
          {tx("Attachments")}
        </h3>
        <AttachmentList id={r.id} />
        {(own || isAdmin) && status !== "withdrawn" && <AddFile id={r.id} />}
      </section>

      {(r.kind === "add" || r.kind === "move") && isAdmin && <RequestAiAdvice request={r} review />}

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
                : MessageSquare;
  return (
    <ol className="space-y-3 border-s border-border ps-4">
      {events.map((e, i) => {
        const I = icon(e);
        const mine = (e.who === "requester") === own;
        return (
          <li key={`${e.date}-${i}`} className="relative">
            <span className="absolute -start-[1.6rem] top-0.5 grid size-6 place-items-center rounded-full border border-border bg-background">
              <I
                className={`size-3.5 ${e.tone === "good" ? "text-success" : e.tone === "bad" ? "text-destructive" : e.tone === "warn" ? "text-warning" : "text-muted-foreground"}`}
                aria-hidden="true"
              />
            </span>
            <p className="text-sm font-medium">
              {tl(e.title)}
              <span className="ms-2 text-xs font-normal text-muted-foreground">
                {e.who === "reviewer" ? tx("Reviewer") : mine ? tx("You") : tx("Requester")} ·{" "}
                {fmtDate(e.date, { dateStyle: "medium", timeStyle: "short" })}
              </span>
            </p>
            {e.body && e.kind !== "submitted" && (
              <p
                className={`mt-1 whitespace-pre-wrap rounded-lg p-2 text-sm ${mine ? "bg-primary/5" : "bg-muted/50"}`}
              >
                {e.body}
              </p>
            )}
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
    <div className="space-y-2">
      <label className="block text-sm font-medium">
        {answering ? tx("Your answer") : tx("Write a message")}
        <textarea
          className={`${fieldClass} min-h-20`}
          maxLength={LONG_MAX}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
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
      className={`inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium text-primary ${busy ? "opacity-60" : ""}`}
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
      className="space-y-2 rounded-xl border border-border bg-card p-4"
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <Users className="size-4" aria-hidden="true" /> {tx("Governance committee")}
      </h3>
      <ul className="space-y-2 text-sm">
        {q.data.map((c, i) => (
          <li key={i}>
            <p>
              <span className="font-medium">{c.meetingTitle}</span>
              {c.meetsAt && <> · {fmtDate(c.meetsAt)}</>} ·{" "}
              {tx("meeting {status}", { status: tl(c.meetingStatus) })}
            </p>
            <p className="text-muted-foreground">
              {c.outcome
                ? `${tx("Committee decision: {outcome}", { outcome: tl(c.outcome.replace("_", " ")) })}${c.decidedAt ? ` (${fmtDate(c.decidedAt)})` : ""}${c.appliedAt ? ` · ${tx("applied to the radar")}` : ""}`
                : tx("On the agenda — waiting for the committee decision.")}
            </p>
            {c.rationale && <p className="mt-1 whitespace-pre-wrap">{c.rationale}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Admin decisions: reason always required, radar impact previewed before confirming. */
function AdminDecisionPanel({ request: r }: { request: TechnologyRequest }) {
  const qLabel = useCategoryLabel();
  const { t, tx, tl, fmtDate } = useI18n();
  const act = useServerFn(actOnRequest);
  const send = useServerFn(sendRequestToCommittee);
  const loadMeetings = useServerFn(listOpenCommitteeMeetings);
  const committee = useFeature("governance_committee");
  const qc = useQueryClient();
  const [choice, setChoice] = useState<ReviewDecision | "publish" | null>(null);
  const [reason, setReason] = useState("");
  const [meeting, setMeeting] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const meetings = useQuery({
    queryKey: ["request-open-meetings"],
    queryFn: () => loadMeetings(),
    enabled: choice === "committee",
  });
  const decidable = r.status === "pending" || r.status === "needs_info";
  const publishable = r.status === "approved" && !r.published_at;
  if (!decidable && !publishable) return null;
  const options: [ReviewDecision, typeof Gavel][] = [
    ["approve", CheckCircle2],
    ["needs_info", HelpCircle],
    ["reject", XCircle],
    ...(committee.allowed ? ([["committee", Users]] as [ReviewDecision, typeof Gavel][]) : []),
  ];
  const label =
    choice === "publish" ? tx("Apply to radar") : choice ? tl(DECISION_LABEL[choice]) : "";
  const reasonErr = decisionReasonError(reason);
  const confirm = async () => {
    if (!choice || reasonErr || (choice === "committee" && !meeting)) return;
    setBusy(true);
    setError("");
    try {
      if (choice === "committee")
        await send({
          data: { id: r.id, meetingId: meeting, reason, title: r.payload.name.slice(0, 160) },
        });
      else
        await act({
          data: {
            id: r.id,
            action: choice === "publish" ? "publish" : choice,
            reason,
            expectedRevision: r.revision,
            assignee: null,
            financial: null,
          },
        });
      toast.success(tx("{action} — done.", { action: label }));
      setChoice(null);
      setReason("");
      await qc.invalidateQueries({ queryKey: ["technology-requests"] });
      await qc.invalidateQueries({ queryKey: ["request-committee", r.id] });
    } catch (e) {
      setError(tl(errMsg(e, "Could not save the decision.")));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      aria-label={tx("Decision")}
      className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-4"
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <Gavel className="size-4" aria-hidden="true" /> {tx("Decision")}
      </h3>
      <div className="flex flex-wrap gap-2">
        {decidable &&
          options.map(([k, I]) => (
            <Button
              key={k}
              variant={k === "approve" ? "default" : k === "reject" ? "destructive" : "outline"}
              onClick={() => {
                setChoice(k);
                setError("");
              }}
            >
              <I className="size-4" /> {tl(DECISION_LABEL[k])}
            </Button>
          ))}
        {publishable && (
          <Button
            onClick={() => {
              setChoice("publish");
              setError("");
            }}
          >
            <Rocket className="size-4" /> {tx("Apply to radar")}
          </Button>
        )}
      </div>
      <Dialog open={!!choice} onOpenChange={(o) => !o && setChoice(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {label}: {r.payload.name}
            </DialogTitle>
            <DialogDescription>
              {choice === "approve" || choice === "publish"
                ? tx("Effect on the radar:")
                : choice === "needs_info"
                  ? tx("The requester is notified and can answer on the request page.")
                  : choice === "committee"
                    ? tx(
                        "The request becomes an agenda item; the committee's decision appears on this request.",
                      )
                    : tx("The requester is notified. Decisions are recorded permanently.")}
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
          {choice === "committee" && (
            <label className="block text-sm font-medium">
              {tx("Meeting")}
              <select
                className={fieldClass}
                value={meeting}
                onChange={(e) => setMeeting(e.target.value)}
              >
                <option value="">
                  {meetings.isPending
                    ? tx("Loading…")
                    : meetings.data?.length
                      ? tx("Choose a meeting…")
                      : tx("No open meetings — plan one in the committee section")}
                </option>
                {meetings.data?.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                    {m.meets_at ? ` · ${fmtDate(m.meets_at)}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm font-medium">
            {tx("Reason (required)")}
            <textarea
              className={`${fieldClass} min-h-24`}
              maxLength={LONG_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={!!reason && !!reasonErr}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setChoice(null)}>
              {tx("Cancel")}
            </Button>
            <Button
              variant={choice === "reject" ? "destructive" : "default"}
              disabled={busy || !!reasonErr || (choice === "committee" && !meeting)}
              onClick={() => void confirm()}
            >
              {busy ? tx("Saving…") : tx("Confirm: {action}", { action: label })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
