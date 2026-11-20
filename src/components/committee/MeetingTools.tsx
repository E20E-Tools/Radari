import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarPlus, FileText, MonitorPlay, Printer, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { MINUTES_MAX, type MeetingDetail } from "@/lib/committee";
import { buildMeetingIcs, icsFileName } from "@/lib/committee-ics";
import { generateMinutesDraft } from "@/lib/committee-minutes-draft";
import { saveCommitteeMinutes } from "@/lib/committee-reports.functions";
import { errText, useCommitteeAction } from "./query";
import { Panel } from "./ui";
import { fmtDate } from "./format";

/** Downloads a calendar invite (Asia/Riyadh) that links to the meeting's pre-read pack. */
export function IcsButton({
  meeting,
  agenda,
  minutesPerItem,
  size = "sm",
}: {
  meeting: { id: string; title: string; meetsAt: string; location: string };
  agenda: string[];
  minutesPerItem: number;
  size?: "sm" | "default";
}) {
  const { tx } = useI18n();
  return (
    <Button
      variant="outline"
      size={size}
      className="print:hidden"
      onClick={() => {
        try {
          const ics = buildMeetingIcs({
            ...meeting,
            url: `${window.location.origin}/committee-pack/${meeting.id}`,
            agenda,
            minutesPerItem,
          });
          const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = icsFileName(meeting.title);
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
          toast.error(errText(e));
        }
      }}
    >
      <CalendarPlus aria-hidden="true" /> {tx("Calendar invite (.ics)")}
    </Button>
  );
}

/** Meeting header shortcuts: pre-read pack, calendar invite and (in session) live meeting mode. */
export function MeetingToolButtons({ d }: { d: MeetingDetail }) {
  const { tx } = useI18n();
  const m = d.meeting;
  return (
    <>
      <Button asChild variant="outline" size="sm">
        <Link to="/committee-pack/$meetingId" params={{ meetingId: m.id }}>
          <FileText aria-hidden="true" /> {tx("Pre-read pack")}
        </Link>
      </Button>
      {m.status !== "finalized" && (
        <IcsButton
          meeting={m}
          agenda={[...d.agenda].sort((a, b) => a.sort - b.sort).map((a) => a.title)}
          minutesPerItem={d.rules.minutesPerItem}
        />
      )}
      {m.status === "held" && (
        <Button asChild size="sm">
          <Link to="/manage/committee/meetings/$meetingId/live" params={{ meetingId: m.id }}>
            <MonitorPlay aria-hidden="true" className="" /> {tx("Live meeting mode")}
          </Link>
        </Button>
      )}
    </>
  );
}

/**
 * Generated, editable minutes draft. Generated from the recorded attendance, recusals,
 * proposals, tallies, decisions, overrides and follow-ups; edited and saved while in session; read-only and
 * printable once finalized.
 */
export function MinutesDraftPanel({ d }: { d: MeetingDetail }) {
  const { tx } = useI18n();
  const save = useServerFn(saveCommitteeMinutes);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const saved = d.minutes;
  const [en, setEn] = useState(saved?.en ?? "");
  useEffect(() => {
    setEn(saved?.en ?? "");
  }, [saved?.en]);
  const editable = d.meeting.status === "held";
  const finalized = d.meeting.status === "finalized";
  if (!editable && !finalized) return null;
  const dirty = en !== (saved?.en ?? "");
  return (
    <Panel
      id="mt-minutes-draft"
      title={tx("Minutes draft")}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link
            to="/manage/committee/meetings/$meetingId/minutes"
            params={{ meetingId: d.meeting.id }}
          >
            <Printer aria-hidden="true" /> {tx("Print or save as PDF")}
          </Link>
        </Button>
      }
    >
      {confirmationDialog}
      <p className="mb-3 text-sm text-muted-foreground">
        {editable
          ? tx(
              "Generate a draft from what was recorded, edit it, then save before finalizing. Decisions and votes themselves stay as recorded.",
            )
          : tx("The minutes are finalized; this text is locked.")}
        {saved?.updatedAt
          ? ` ${tx("Last saved {date}.", { date: fmtDate(saved.updatedAt, true) })}`
          : ""}
      </p>
      <Textarea
        id="minutes-editor"
        aria-label={tx("Minutes draft")}
        rows={16}
        maxLength={MINUTES_MAX}
        readOnly={!editable}
        value={en}
        onChange={(e) => setEn(e.target.value)}
        placeholder={editable ? tx("Use Generate draft to start from the recorded decisions.") : ""}
        className="font-mono text-sm"
      />
      <p className="mt-1 text-xs text-muted-foreground">
        {tx("{n} of {max} characters", { n: en.length, max: MINUTES_MAX })}
      </p>
      {editable && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              if (
                en.trim() &&
                !(await confirm(tx("Replace the current text with a newly generated draft?"), {
                  title: tx("Generate minutes draft?"),
                  confirmLabel: tx("Generate draft"),
                }))
              )
                return;
              setEn(generateMinutesDraft(d, "en"));
            }}
          >
            <Wand2 aria-hidden="true" /> {tx("Generate draft")}
          </Button>
          <Button
            size="sm"
            disabled={!dirty || busy}
            onClick={() =>
              void run(() => save({ data: { meetingId: d.meeting.id, en } }), "Minutes draft saved")
            }
          >
            {tx("Save minutes draft")}
          </Button>
        </div>
      )}
    </Panel>
  );
}
