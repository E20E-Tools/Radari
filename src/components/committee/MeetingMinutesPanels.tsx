import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Mail, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useFeatures } from "@/lib/feature-provider";
import { useRadarStore } from "@/lib/radar-store";
import { isActionOverdue, type MeetingDetail } from "@/lib/committee";
import { saveCommitteeMeeting } from "@/lib/committee-meetings.functions";
import { committeeEmailStatus, sendCommitteeMom } from "@/lib/committee-actions.functions";
import { draftCommitteeSummary } from "@/lib/committee-reports.functions";
import { exportExcel } from "@/lib/report-export";
import { errText, useCommitteeAction } from "./query";
import { downloadMinutesPdf, minutesFileName, minutesTables } from "./minutes";
import { ActionBadge, Panel } from "./ui";
import { fmtDate } from "./format";

export function MinutesPanel({ d, locked }: { d: MeetingDetail; locked: boolean }) {
  const { tx } = useI18n();
  const { settings } = useRadarStore();
  const features = useFeatures();
  const save = useServerFn(saveCommitteeMeeting);
  const draft = useServerFn(draftCommitteeSummary);
  const emailStatus = useServerFn(committeeEmailStatus);
  const send = useServerFn(sendCommitteeMom);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [summary, setSummary] = useState(d.meeting.summary);
  const [drafting, setDrafting] = useState(false);
  const [copyMe, setCopyMe] = useState(false);
  useEffect(() => setSummary(d.meeting.summary), [d.meeting.summary]);
  const email = useQuery({
    queryKey: ["committee", "email-status"],
    queryFn: () => emailStatus(),
    staleTime: 60_000,
    retry: false,
  });
  const site = settings.title || "Technology Radar";
  const dirty = summary !== d.meeting.summary;
  return (
    <Panel
      id="mt-minutes"
      title={tx("Minutes")}
      actions={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void downloadMinutesPdf(d, site, settings.logo).catch((e) => toast.error(errText(e)))
            }
          >
            <Download aria-hidden="true" />{" "}
            {locked ? tx("Minutes (PDF)") : tx("Draft minutes (PDF)")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void exportExcel(minutesTables(d, site), minutesFileName(d))}
          >
            <FileSpreadsheet aria-hidden="true" /> {tx("Excel")}
          </Button>
        </>
      }
    >
      {confirmationDialog}
      <label className="block text-sm">
        {tx("Summary")}
        <Textarea
          className="mt-1"
          rows={4}
          maxLength={4000}
          disabled={locked}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder={tx("A short paragraph summarising the meeting's outcome.")}
        />
      </label>
      {!locked && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={!dirty || busy}
            onClick={() =>
              void run(
                () =>
                  save({
                    data: {
                      id: d.meeting.id,
                      title: d.meeting.title,
                      meetsAt: d.meeting.meetsAt,
                      location: d.meeting.location,
                      periodLabel: d.meeting.periodLabel,
                      summary,
                    },
                  }),
                "Summary saved",
              )
            }
          >
            {tx("Save summary")}
          </Button>
          {features.allowed("ai") && (
            <Button
              size="sm"
              variant="outline"
              disabled={drafting || !d.agenda.some((a) => a.decision)}
              onClick={async () => {
                setDrafting(true);
                try {
                  const r = await draft({
                    data: { meetingId: d.meeting.id, requestId: crypto.randomUUID() },
                  });
                  if (r.ok) setSummary(r.text);
                  else toast.error(r.error);
                } catch (e) {
                  toast.error(errText(e));
                } finally {
                  setDrafting(false);
                }
              }}
            >
              <Sparkles aria-hidden="true" /> {drafting ? tx("Drafting…") : tx("Draft with AI")}
            </Button>
          )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-3">
        <Button
          size="sm"
          variant="outline"
          disabled={!email.data?.configured || !email.data?.released || !locked || busy}
          onClick={async () => {
            const count = d.attendance.filter(
              (a) => d.members.find((m) => m.id === a.memberId)?.active,
            ).length;
            if (
              !(await confirm(
                tx(
                  'Email the minutes of "{title}" as a PDF to {count} active member(s) on the attendance list{v}?',
                  { title: d.meeting.title, count, v: copyMe ? ", plus a copy to you" : "" },
                ),
                { title: tx("Email the minutes?"), confirmLabel: tx("Send") },
              ))
            )
              return;
            const r = await run(() =>
              send({ data: { meetingId: d.meeting.id, includeSelf: copyMe } }),
            );
            if (r && !r.ok) toast.error(r.error);
            else if (r?.ok)
              toast.success(
                tx("Minutes sent to {recipients} recipient(s).", { recipients: r.recipients }),
              );
          }}
        >
          <Mail aria-hidden="true" /> {tx("Email minutes")}
        </Button>
        {email.data?.configured && (
          <label className="flex items-center gap-1.5 text-xs">
            <Checkbox checked={copyMe} onCheckedChange={(v) => setCopyMe(v === true)} />{" "}
            {tx("Copy me")}
          </label>
        )}
        <p className="text-xs text-muted-foreground">
          {email.data?.configured === false
            ? tx("Email sending isn't set up yet; download the PDF instead.")
            : email.data && !email.data.released
              ? tx(
                  "Committee email is on hold until the owner releases live notifications; download the PDF instead.",
                )
              : !locked
                ? tx("Minutes can be emailed once finalized.")
                : ""}
        </p>
      </div>
    </Panel>
  );
}

/** Unfinished follow-ups from earlier meetings, reviewed at the start of this one. */
export function MattersArisingPanel({ d }: { d: MeetingDetail }) {
  const { tl, tx } = useI18n();
  const byId = new Map(d.members.map((m) => [m.id, m.fullName]));
  return (
    <Panel
      id="mt-arising"
      title={tx("Matters arising ({length})", { length: d.mattersArising.length })}
    >
      <p className="mb-3 text-sm text-muted-foreground">
        {tx("Follow-ups from earlier meetings that are not done yet. Overdue ones come first.")}
      </p>
      <ul className="space-y-2">
        {d.mattersArising.map((a) => {
          const overdue = isActionOverdue(a);
          return (
            <li
              key={a.id}
              className={`flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm ${overdue ? "border-destructive/50 bg-destructive/5" : "border-border"}`}
            >
              <span className="min-w-0 flex-1 basis-full text-foreground [overflow-wrap:anywhere] sm:basis-0">
                {tl(a.description)}
                <span className="block text-xs text-muted-foreground">
                  {(a.ownerMemberId ? byId.get(a.ownerMemberId) : a.ownerName) || "—"} ·{" "}
                  <Link
                    to="/manage/committee/meetings/$meetingId"
                    params={{ meetingId: a.meetingId }}
                    className="underline-offset-4 hover:underline"
                  >
                    {a.meetingTitle}
                  </Link>
                </span>
              </span>
              <span className="whitespace-nowrap text-xs text-muted-foreground">
                {a.dueDate ? fmtDate(a.dueDate) : "—"}
              </span>
              <ActionBadge status={a.status} overdue={overdue} />
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
