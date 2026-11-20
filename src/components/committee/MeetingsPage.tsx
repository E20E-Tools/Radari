import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CalendarPlus, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/analyze/AnalyzePage";
import { ROLE_LABELS, nextMeetingDate, periodLabel } from "@/lib/committee";
import { STAGES, stageFromCounts, type MeetingSummary } from "@/lib/committee-flow";
import { addCommitteeAgendaItem } from "@/lib/committee-agenda.functions";
import { createCommitteeMeeting } from "@/lib/committee-meetings.functions";
import { committeeHomeQuery, errText, useCommitteeAction } from "./query";
import { AgendaPicker, type AgendaPick } from "./AgendaPicker";
import { MeetingBadge, StatusBadge } from "./ui";
import { fmtDate, toLocalInput } from "./format";

export function MeetingsPage() {
  const { tx } = useI18n();
  const { data } = useSuspenseQuery(committeeHomeQuery());
  const [open, setOpen] = useState(false);
  const upcoming = data.meetings
    .filter((m) => m.status !== "finalized")
    .sort((a, b) => a.meetsAt.localeCompare(b.meetsAt));
  const past = data.meetings.filter((m) => m.status === "finalized");
  const suggested = nextMeetingDate(data.cadence, data.meetings);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted-foreground">
          {tx("Next suggested date:")}{" "}
          <strong className="text-foreground">{fmtDate(suggested.toISOString())}</strong>{" "}
          {tx("({v} cadence)", {
            v: data.cadence === "quarterly" ? tx("quarterly") : tx("half-yearly"),
          })}
        </p>
        <Button className="ms-auto" onClick={() => setOpen(true)}>
          <CalendarPlus aria-hidden="true" /> {tx("Plan a meeting")}
        </Button>
      </div>
      {!data.meetings.length ? (
        <EmptyState
          title={tx("No meetings yet")}
          body={tx(
            "Plan the first meeting: pick a date, invite members and choose the items to discuss.",
          )}
          action={<Button onClick={() => setOpen(true)}>{tx("Plan a meeting")}</Button>}
        />
      ) : (
        <>
          <MeetingList
            title={tx("Upcoming and in progress")}
            id="mt-up"
            meetings={upcoming}
            empty={tx("No meeting in progress.")}
          />
          <MeetingList
            title={tx("Finalized")}
            id="mt-past"
            meetings={past}
            empty={tx("No finalized minutes yet.")}
          />
        </>
      )}
      <PlanMeetingDialog open={open} onOpenChange={setOpen} suggested={suggested} />
    </div>
  );
}

function MeetingList({
  title,
  id,
  meetings,
  empty,
}: {
  title: string;
  id: string;
  meetings: MeetingSummary[];
  empty: string;
}) {
  const { tl, tx } = useI18n();
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h2 id={id} className="font-display text-base font-semibold text-foreground">
        {title}
      </h2>
      {meetings.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {meetings.map((m) => {
            const stage = STAGES.find((s) => s.id === stageFromCounts(m.status, m.counts));
            return (
              <li key={m.id}>
                <Link
                  to="/manage/committee/meetings/$meetingId"
                  params={{ meetingId: m.id }}
                  className="block rounded-xl border border-border bg-card p-4 shadow-sm transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex flex-wrap items-start gap-2">
                    <span className="min-w-0 flex-1 font-medium text-foreground">
                      {tl(m.title)}
                    </span>
                    <MeetingBadge status={m.status} />
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {fmtDate(m.meetsAt, true)}
                    {m.periodLabel ? ` · ${m.periodLabel}` : ""}
                  </p>
                  {m.location && (
                    <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                      <MapPin aria-hidden="true" className="size-3" /> {m.location}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <StatusBadge tone="neutral">
                      {tx("Stage:")} {tl(stage?.label ?? "")}
                    </StatusBadge>
                    <StatusBadge tone="neutral">
                      {m.counts.items === 1
                        ? tx("{n} item", { n: m.counts.items })
                        : tx("{n} items", { n: m.counts.items })}
                    </StatusBadge>
                    {m.counts.undecided > 0 && m.status !== "draft" && (
                      <StatusBadge tone="warning">
                        {tx("{n} undecided", { n: m.counts.undecided })}
                      </StatusBadge>
                    )}
                    {m.counts.pendingApply > 0 && (
                      <StatusBadge tone="warning">
                        {tx("{pendingApply} to apply", { pendingApply: m.counts.pendingApply })}
                      </StatusBadge>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

const STEPS = ["Date & place", "Members", "Agenda items"] as const;

/** Three short steps: when and where, who is invited, what is discussed (items optional). */
function PlanMeetingDialog({
  open,
  onOpenChange,
  suggested,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  suggested: Date;
}) {
  const { tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeHomeQuery());
  const navigate = useNavigate();
  const create = useServerFn(createCommitteeMeeting);
  const addItem = useServerFn(addCommitteeAgendaItem);
  const { run, busy } = useCommitteeAction();
  const start = new Date(suggested);
  start.setHours(10, 0, 0, 0);
  const period = periodLabel(data.cadence, start);
  const active = data.members.filter((m) => m.active);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    title: `Governance committee — ${period}`,
    when: toLocalInput(start.toISOString()),
    location: "",
    periodLabel: period,
  });
  const [invited, setInvited] = useState<string[]>(active.map((m) => m.id));
  const [picked, setPicked] = useState<AgendaPick[]>([]);
  const validDate = !Number.isNaN(new Date(form.when).getTime());
  const reset = () => {
    setStep(0);
    setPicked([]);
  };
  const submit = async () => {
    const id = await run(async () => {
      const meetingId = await create({
        data: {
          title: form.title,
          meetsAt: new Date(form.when).toISOString(),
          location: form.location,
          periodLabel: form.periodLabel,
          memberIds: invited,
        },
      });
      let failed = 0;
      for (const p of picked) {
        try {
          await addItem({
            data: { meetingId, kind: p.kind, ref: p.ref, entry: p.entry, title: p.title },
          });
        } catch (e) {
          failed++;
          toast.error(`${p.title}: ${errText(e)}`);
        }
      }
      return { meetingId, failed };
    }, "Meeting planned");
    if (id) {
      onOpenChange(false);
      reset();
      void navigate({
        to: "/manage/committee/meetings/$meetingId",
        params: { meetingId: id.meetingId },
      });
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) reset();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{tx("Plan a meeting")}</DialogTitle>
          <DialogDescription>
            {tx("Step {v} of 3 —", { v: step + 1 })} {STEPS[step]}
          </DialogDescription>
        </DialogHeader>
        <ol aria-hidden="true" className="flex gap-1">
          {STEPS.map((s, i) => (
            <li
              key={s}
              className={`h-1 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </ol>
        {step === 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm sm:col-span-2">
              {tx("Title")}
              <Input
                value={form.title}
                maxLength={200}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </label>
            <label className="text-sm">
              {tx("Date and time")}
              <Input
                type="datetime-local"
                value={form.when}
                onChange={(e) => setForm({ ...form, when: e.target.value })}
              />
            </label>
            <label className="text-sm">
              {tx("Period")}
              <Input
                value={form.periodLabel}
                maxLength={40}
                onChange={(e) => setForm({ ...form, periodLabel: e.target.value })}
              />
            </label>
            <label className="text-sm sm:col-span-2">
              {tx("Location or online link (optional)")}
              <Input
                value={form.location}
                maxLength={300}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </label>
          </div>
        )}
        {step === 1 &&
          (active.length ? (
            <fieldset className="space-y-2">
              <legend className="text-sm text-muted-foreground">
                {tx("Invite members (you can change this later).")}
              </legend>
              <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
                {active.map((m) => (
                  <li key={m.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                      <Checkbox
                        checked={invited.includes(m.id)}
                        onCheckedChange={(v) =>
                          setInvited(
                            v === true ? [...invited, m.id] : invited.filter((x) => x !== m.id),
                          )
                        }
                      />
                      <span className="flex-1 text-foreground">{m.fullName}</span>
                      <span className="text-xs text-muted-foreground">
                        {tl(ROLE_LABELS[m.role])}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tx("No active members yet. You can still plan the meeting and")}{" "}
              <Link to="/manage/committee/members" className="underline">
                {tx("add members")}
              </Link>{" "}
              {tx("later.")}
            </p>
          ))}
        {step === 2 && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              {tx(
                "Choose what to discuss. Proposals from requests and AI drafts are filled in for you. You can add or reorder items later.",
              )}
            </p>
            <AgendaPicker picked={picked} onChange={setPicked} />
          </div>
        )}
        <DialogFooter className="gap-2">
          {step > 0 && (
            <Button variant="outline" onClick={() => setStep(step - 1)} disabled={busy}>
              {tx("Back")}
            </Button>
          )}
          {step < 2 ? (
            <Button onClick={() => setStep(step + 1)} disabled={!form.title.trim() || !validDate}>
              {tx("Next")}
            </Button>
          ) : (
            <Button onClick={submit} disabled={busy || !form.title.trim() || !validDate}>
              {busy
                ? tx("Creating…")
                : picked.length
                  ? picked.length === 1
                    ? tx("Create with {length} item", { length: picked.length })
                    : tx("Create with {length} items", { length: picked.length })
                  : tx("Create meeting")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
