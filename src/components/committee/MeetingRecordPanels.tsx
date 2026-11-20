import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import {
  ATTENDANCE_LABELS,
  ROLE_LABELS,
  isActionOverdue,
  type ActionItem,
  type AttendanceStatus,
  type MeetingDetail,
} from "@/lib/committee";
import { quorumState } from "@/lib/committee-rules";
import { markCommitteeAttendance } from "@/lib/committee-meetings.functions";
import {
  removeCommitteeAction,
  setCommitteeActionStatus,
  upsertCommitteeAction,
} from "@/lib/committee-actions.functions";
import { useCommitteeAction } from "./query";
import { ActionBadge, Panel, SampleBadge, StatusBadge } from "./ui";
import { field } from "./format";

export function AttendancePanel({ d, locked }: { d: MeetingDetail; locked: boolean }) {
  const { tl, tx } = useI18n();
  const mark = useServerFn(markCommitteeAttendance);
  const { run } = useCommitteeAction();
  const status = new Map(d.attendance.map((a) => [a.memberId, a.status]));
  const listed = d.members.filter((m) => status.has(m.id));
  const others = d.members.filter((m) => m.active && !status.has(m.id));
  const presentVoters = listed.filter(
    (m) =>
      m.active && (m.role === "chair" || m.role === "member") && status.get(m.id) === "present",
  ).length;
  const q = quorumState(d.rules.quorumMode, d.rules.quorum, d.rules.voting, presentVoters);
  const [invite, setInvite] = useState("");
  const set = (memberId: string, s: AttendanceStatus | null) =>
    run(() => mark({ data: { meetingId: d.meeting.id, memberId, status: s } }));
  return (
    <Panel id="mt-att" title={tx("Attendance")}>
      <p className="mb-3 text-sm">
        <StatusBadge tone={q.met ? "success" : "warning"}>
          {q.met
            ? tx("Quorum met: {present} voting members present, {required} required", {
                present: q.present,
                required: q.required,
              })
            : tx("Quorum not met: {present} voting members present, {required} required", {
                present: q.present,
                required: q.required,
              })}
        </StatusBadge>
      </p>
      {listed.length ? (
        <ul className="space-y-2">
          {listed.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 text-sm text-foreground">
                <span className="flex flex-wrap items-center gap-2">
                  {m.fullName}
                  {m.isSample && <SampleBadge />}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {tl(ROLE_LABELS[m.role])}
                </span>
              </span>
              <label className="w-36">
                <span className="sr-only">
                  {tx("Attendance for {fullName}", { fullName: m.fullName })}
                </span>
                <select
                  className={`${field} mt-0`}
                  disabled={locked}
                  value={status.get(m.id)}
                  onChange={(e) => void set(m.id, e.target.value as AttendanceStatus)}
                >
                  {(Object.keys(ATTENDANCE_LABELS) as AttendanceStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {tl(ATTENDANCE_LABELS[s])}
                    </option>
                  ))}
                </select>
              </label>
              {!locked && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={tx("Remove {fullName} from this meeting", { fullName: m.fullName })}
                  onClick={() => void set(m.id, null)}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{tx("Nobody is invited yet.")}</p>
      )}
      {!locked && others.length > 0 && (
        <div className="mt-3 flex items-end gap-2">
          <label className="flex-1 text-sm">
            {tx("Invite another member")}
            <select className={field} value={invite} onChange={(e) => setInvite(e.target.value)}>
              <option value="">{tx("Choose…")}</option>
              {others.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName} ({tl(ROLE_LABELS[m.role])})
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            disabled={!invite}
            onClick={async () => {
              await set(invite, "invited");
              setInvite("");
            }}
          >
            {tx("Invite")}
          </Button>
        </div>
      )}
    </Panel>
  );
}

export function FollowUpsPanel({ d, locked }: { d: MeetingDetail; locked: boolean }) {
  const { tl, tx } = useI18n();
  const upsert = useServerFn(upsertCommitteeAction);
  const remove = useServerFn(removeCommitteeAction);
  const setStatus = useServerFn(setCommitteeActionStatus);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const blank = { description: "", owner: "", ownerName: "", due: "", item: "" };
  const [f, setF] = useState(blank);
  const byId = new Map(d.members.map((m) => [m.id, m.fullName]));
  const items = new Map(d.agenda.map((a) => [a.id, a.title]));
  const owner = (a: ActionItem) =>
    (a.ownerMemberId ? byId.get(a.ownerMemberId) : a.ownerName) || "—";
  return (
    <Panel id="mt-follow" title={tx("Follow-ups ({length})", { length: d.actions.length })}>
      {confirmationDialog}
      {!locked && (
        <form
          className="mb-4 grid gap-2 rounded-lg border border-border p-3 md:grid-cols-6"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(
              () =>
                upsert({
                  data: {
                    id: null,
                    meetingId: d.meeting.id,
                    agendaItemId: f.item || null,
                    description: f.description,
                    ownerMemberId: f.owner || null,
                    ownerName: f.owner ? "" : f.ownerName,
                    dueDate: f.due || null,
                    status: "open",
                  },
                }),
              "Follow-up added",
            );
            if (r) setF(blank);
          }}
        >
          <label className="text-sm md:col-span-2">
            {tx("Follow-up")}
            <Input
              required
              maxLength={500}
              value={f.description}
              onChange={(e) => setF({ ...f, description: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {tx("Owner")}
            <select
              className={field}
              value={f.owner}
              onChange={(e) => setF({ ...f, owner: e.target.value })}
            >
              <option value="">{tx("Someone else…")}</option>
              {d.members
                .filter((m) => m.active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName}
                  </option>
                ))}
            </select>
          </label>
          {!f.owner ? (
            <label className="text-sm">
              {tx("Owner name")}
              <Input
                maxLength={120}
                value={f.ownerName}
                onChange={(e) => setF({ ...f, ownerName: e.target.value })}
              />
            </label>
          ) : (
            <span className="hidden md:block" />
          )}
          <label className="text-sm">
            {tx("Due date")}
            <Input
              type="date"
              value={f.due}
              onChange={(e) => setF({ ...f, due: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {tx("Related item")}
            <select
              className={field}
              value={f.item}
              onChange={(e) => setF({ ...f, item: e.target.value })}
            >
              <option value="">{tx("None")}</option>
              {d.agenda.map((a) => (
                <option key={a.id} value={a.id}>
                  {tl(a.title)}
                </option>
              ))}
            </select>
          </label>
          <div className="md:col-span-6">
            <Button type="submit" size="sm" disabled={busy || !f.description.trim()}>
              <Plus aria-hidden="true" /> {tx("Add follow-up")}
            </Button>
          </div>
        </form>
      )}
      {d.actions.length ? (
        <ul className="divide-y divide-border">
          {d.actions.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-foreground">{tl(a.description)}</p>
                <p className="text-xs text-muted-foreground">
                  {owner(a)} ·{" "}
                  {a.dueDate ? tx("due {dueDate}", { dueDate: a.dueDate }) : tx("no due date")}
                  {a.agendaItemId && items.get(a.agendaItemId)
                    ? ` · ${items.get(a.agendaItemId)}`
                    : ""}
                </p>
              </div>
              <ActionBadge status={a.status} overdue={isActionOverdue(a)} />
              <label>
                <span className="sr-only">
                  {tx("Status of {description}", { description: tl(a.description) })}
                </span>
                <select
                  className={`${field} mt-0 w-36`}
                  value={a.status}
                  onChange={(e) =>
                    void run(
                      () =>
                        setStatus({
                          data: { id: a.id, status: e.target.value as ActionItem["status"] },
                        }),
                      "Status updated",
                    )
                  }
                >
                  <option value="open">{tx("Open")}</option>
                  <option value="in_progress">{tx("In progress")}</option>
                  <option value="done">{tx("Done")}</option>
                </select>
              </label>
              {!locked && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={tx("Remove follow-up {description}", { description: a.description })}
                  onClick={async () => {
                    if (
                      !(await confirm(tx("Remove this follow-up?"), {
                        title: tx("Remove follow-up?"),
                        confirmLabel: tx("Remove"),
                      }))
                    )
                      return;
                    await run(() => remove({ data: { id: a.id } }), "Follow-up removed");
                  }}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {locked
            ? tx("No follow-ups were recorded.")
            : tx("No follow-ups yet. Add who does what by when before finalizing.")}
        </p>
      )}
    </Panel>
  );
}
