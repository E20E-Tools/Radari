import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ArrowRight, Pencil, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { type MeetingDetail } from "@/lib/committee";
import { STAGES, currentStage, primaryStep, type PrimaryStep } from "@/lib/committee-flow";
import {
  advanceCommitteeMeeting,
  deleteCommitteeMeeting,
  saveCommitteeMeeting,
} from "@/lib/committee-meetings.functions";
import { useCommitteeAction } from "./query";
import { MeetingBadge, StatusBadge } from "./ui";
import { fmtDate, toLocalInput } from "./format";
import { MeetingToolButtons } from "./MeetingTools";

export function MeetingHeader({ d }: { d: MeetingDetail }) {
  const { tl, tx } = useI18n();
  const [edit, setEdit] = useState(false);
  const navigate = useNavigate();
  const remove = useServerFn(deleteCommitteeMeeting);
  const { run } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const m = d.meeting;
  return (
    <div className="space-y-2">
      {confirmationDialog}
      <Link
        to="/manage/committee/meetings"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> {tx("All meetings")}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 font-display text-xl font-semibold text-foreground [overflow-wrap:anywhere]">
          {tl(m.title)}
        </h2>
        <MeetingBadge status={m.status} />
        <div className="ms-auto flex flex-wrap gap-2">
          <MeetingToolButtons d={d} />
          {m.status !== "finalized" && (
            <Button variant="outline" size="sm" onClick={() => setEdit(true)}>
              <Pencil aria-hidden="true" /> {tx("Edit details")}
            </Button>
          )}
          {m.status === "draft" && (
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (
                  !(await confirm(tx('Delete "{title}" with its agenda?', { title: m.title }), {
                    title: tx("Delete meeting?"),
                    confirmLabel: tx("Delete"),
                  }))
                )
                  return;
                const r = await run(() => remove({ data: { id: m.id } }), "Meeting deleted");
                if (r) void navigate({ to: "/manage/committee/meetings" });
              }}
            >
              <Trash2 aria-hidden="true" /> {tx("Delete")}
            </Button>
          )}
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {fmtDate(m.meetsAt, true)}
        {m.location ? ` · ${m.location}` : ""}
        {m.periodLabel ? ` · ${m.periodLabel}` : ""}
      </p>
      <EditDetailsDialog d={d} open={edit} onOpenChange={setEdit} />
    </div>
  );
}

function EditDetailsDialog({
  d,
  open,
  onOpenChange,
}: {
  d: MeetingDetail;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { tx } = useI18n();
  const save = useServerFn(saveCommitteeMeeting);
  const { run, busy } = useCommitteeAction();
  const [f, setF] = useState({ title: "", when: "", location: "", periodLabel: "" });
  useEffect(() => {
    if (open)
      setF({
        title: d.meeting.title,
        when: toLocalInput(d.meeting.meetsAt),
        location: d.meeting.location,
        periodLabel: d.meeting.periodLabel,
      });
  }, [open, d.meeting]);
  const valid = f.title.trim() && !Number.isNaN(new Date(f.when).getTime());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tx("Meeting details")}</DialogTitle>
          <DialogDescription>
            {tx("Change the title, date or place of this meeting.")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">
            {tx("Title")}
            <Input
              value={f.title}
              maxLength={200}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {tx("Date and time")}
            <Input
              type="datetime-local"
              value={f.when}
              onChange={(e) => setF({ ...f, when: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {tx("Period")}
            <Input
              value={f.periodLabel}
              maxLength={40}
              onChange={(e) => setF({ ...f, periodLabel: e.target.value })}
            />
          </label>
          <label className="text-sm sm:col-span-2">
            {tx("Location or online link")}
            <Input
              value={f.location}
              maxLength={300}
              onChange={(e) => setF({ ...f, location: e.target.value })}
            />
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {tx("Cancel")}
          </Button>
          <Button
            disabled={!valid || busy}
            onClick={async () => {
              const r = await run(
                () =>
                  save({
                    data: {
                      id: d.meeting.id,
                      title: f.title,
                      meetsAt: new Date(f.when).toISOString(),
                      location: f.location,
                      periodLabel: f.periodLabel,
                      summary: d.meeting.summary,
                    },
                  }),
                "Details saved",
              );
              if (r) onOpenChange(false);
            }}
          >
            {tx("Save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NextStepCard({ d }: { d: MeetingDetail }) {
  const { tl, tx } = useI18n();
  const navigate = useNavigate();
  const advance = useServerFn(advanceCommitteeMeeting);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const stage = currentStage(d.meeting.status, d.agenda);
  const def = STAGES.find((s) => s.id === stage)!;
  const step = primaryStep(d.meeting.status, d.agenda);
  const to = (status: "draft" | "review" | "held" | "finalized", msg: string) =>
    run(() => advance({ data: { id: d.meeting.id, to: status } }), msg);
  const scrollTo = (el: string) =>
    document.getElementById(el)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const go = async (s: PrimaryStep) => {
    switch (s.kind) {
      case "add_item":
        return scrollTo("mt-agenda");
      case "to_review":
        return to("review", "Agenda sent to review");
      case "open_session":
        if (
          !(await confirm(
            tx(
              "Open the session? Votes and decisions can then be recorded. Agenda items can no longer be added.",
            ),
            { title: tx("Open the session?"), confirmLabel: tx("Open session"), reversible: true },
          ))
        )
          return;
        return to("held", "Session opened");
      case "decide_item":
      case "apply_item":
        return navigate({ to: "/manage/committee/items/$itemId", params: { itemId: s.itemId } });
      case "finalize": {
        const missing =
          d.actions.length === 0
            ? "\n\nNo follow-ups are recorded. Follow-ups can't be added after finalizing."
            : "";
        if (
          !(await confirm(
            tx(
              'Finalize the minutes of "{title}"? Decisions, attendance, discussion and follow-ups are locked. Follow-up status can still be updated and approved changes can still be applied.{missing}',
              { title: d.meeting.title, missing },
            ),
            { title: tx("Finalize the minutes?"), confirmLabel: tx("Finalize") },
          ))
        )
          return;
        return to("finalized", "Minutes finalized");
      }
      default:
        return scrollTo("mt-follow");
    }
  };
  const back =
    d.meeting.status === "review"
      ? { label: tx("Back to agenda"), to: "draft" as const }
      : d.meeting.status === "held"
        ? { label: tx("Back to review"), to: "review" as const }
        : null;
  return (
    <section
      aria-labelledby="mt-next"
      className="rounded-xl border border-primary/40 bg-primary/5 p-4"
    >
      {confirmationDialog}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 id="mt-next" className="font-display text-base font-semibold text-foreground">
            {tx("Now:")} {tl(def.label)}
          </h2>
          <p className="text-sm text-foreground">{tl(def.need)}</p>
          <p className="text-xs text-muted-foreground">
            {tx("Responsible:")} {tl(def.owner)}
          </p>
          {step.kind === "open_session" && step.warning && (
            <p className="text-xs text-foreground">
              <StatusBadge tone="warning">{tx("Note")}</StatusBadge> {step.warning}
            </p>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {back && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => to(back.to, back.label.replace("Back to", "Moved back to"))}
            >
              <Undo2 aria-hidden="true" /> {tl(back.label)}
            </Button>
          )}
          <Button
            disabled={busy || (step.kind === "open_session" && !d.rules.ready)}
            onClick={() => void go(step)}
          >
            {tl(step.label)} <ArrowRight aria-hidden="true" className="" />
          </Button>
        </div>
      </div>
    </section>
  );
}
