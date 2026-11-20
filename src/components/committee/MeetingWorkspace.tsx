import { useSuspenseQuery } from "@tanstack/react-query";
import { currentStage } from "@/lib/committee-flow";
import { CommitteeReadinessNotice } from "./CommitteeRules";
import { committeeMeetingQuery } from "./query";
import { Stepper } from "./ui";
import { MinutesDraftPanel } from "./MeetingTools";
import { AgendaPanel } from "./MeetingAgendaPanel";
import { MinutesPanel, MattersArisingPanel } from "./MeetingMinutesPanels";
import { MeetingHeader, NextStepCard } from "./MeetingOverview";
import { AttendancePanel, FollowUpsPanel } from "./MeetingRecordPanels";

/** One meeting from agenda to follow-up: the stepper shows where it is and the single next step. */
export function MeetingWorkspace({ id }: { id: string }) {
  const { data: d } = useSuspenseQuery(committeeMeetingQuery(id));
  const locked = d.meeting.status === "finalized";
  return (
    <div className="space-y-6">
      <MeetingHeader d={d} />
      <Stepper current={currentStage(d.meeting.status, d.agenda)} />
      {d.meeting.status !== "finalized" && <CommitteeReadinessNotice rules={d.rules} />}
      <NextStepCard d={d} />
      {d.mattersArising.length > 0 && <MattersArisingPanel d={d} />}
      <div className="grid gap-6 lg:grid-cols-3">
        <AgendaPanel d={d} className="lg:col-span-2" />
        <AttendancePanel d={d} locked={locked} />
      </div>
      <FollowUpsPanel d={d} locked={locked} />
      <MinutesDraftPanel d={d} />
      <MinutesPanel d={d} locked={locked} />
    </div>
  );
}
