import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/analyze/AnalyzePage";
import { isActionOverdue, type ActionStatus } from "@/lib/committee";
import { setCommitteeActionStatus } from "@/lib/committee-actions.functions";
import { committeeHomeQuery, useCommitteeAction } from "./query";
import { ActionBadge } from "./ui";
import { field, fmtDate } from "./format";
import { UnappliedPanel } from "./UnappliedPanel";

type View = "open" | "overdue" | "done" | "all";
const VIEWS: { id: View; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "overdue", label: "Overdue" },
  { id: "done", label: "Done" },
  { id: "all", label: "All" },
];

/** Follow-ups across all meetings: owner, due date, status and overdue alerts. */
export function ActionsPage() {
  const { tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeHomeQuery());
  const setStatus = useServerFn(setCommitteeActionStatus);
  const { run } = useCommitteeAction();
  const [view, setView] = useState<View>("open");
  const [owner, setOwner] = useState("");
  const names = new Map(data.members.map((m) => [m.id, m.fullName]));
  const ownerOf = (a: { ownerMemberId: string | null; ownerName: string }) =>
    (a.ownerMemberId ? names.get(a.ownerMemberId) : a.ownerName) || "—";
  const overdue = data.actions.filter((a) => isActionOverdue(a));
  const shown = useMemo(
    () =>
      data.actions.filter(
        (a) =>
          (view === "all" ||
            (view === "open" && a.status !== "done") ||
            (view === "done" && a.status === "done") ||
            (view === "overdue" && isActionOverdue(a))) &&
          (!owner ||
            (owner === "me" ? a.ownerMemberId === data.me.memberId : a.ownerMemberId === owner)),
      ),
    [data.actions, data.me.memberId, view, owner],
  );
  if (!data.actions.length)
    return (
      <div className="space-y-4">
        <UnappliedPanel />
        <EmptyState
          title={tx("No follow-ups yet")}
          body={tx(
            "Follow-ups are added in a meeting: who does what by when. They appear here across all meetings.",
          )}
        />
      </div>
    );
  return (
    <div className="space-y-4">
      <UnappliedPanel />
      {overdue.length > 0 && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-foreground"
        >
          <AlertTriangle aria-hidden="true" className="size-4 text-destructive" />
          {tx("{length} follow-up(s) overdue.", { length: overdue.length })}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label={tx("Show")} className="flex flex-wrap gap-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => setView(v.id)}
              className="rounded-full border border-border px-3 py-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-foreground"
            >
              {tl(v.label)}
            </button>
          ))}
        </div>
        <label className="ms-auto w-56 text-sm">
          {tx("Owner")}
          <select className={field} value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">{tx("Everyone")}</option>
            {data.me.memberId && <option value="me">{tx("Me")}</option>}
            {data.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.length ? (
        <div className="overflow-x-auto rounded-xl border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">{tx("Follow-up")}</TableHead>
                <TableHead>{tx("Owner")}</TableHead>
                <TableHead>{tx("Due")}</TableHead>
                <TableHead>{tx("Meeting")}</TableHead>
                <TableHead>{tx("Status")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((a) => (
                <TableRow
                  key={a.id}
                  className={isActionOverdue(a) ? "bg-destructive/5" : undefined}
                >
                  <TableCell className="text-foreground">{tl(a.description)}</TableCell>
                  <TableCell>{ownerOf(a)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="me-2">{a.dueDate ? fmtDate(a.dueDate) : "—"}</span>
                    {isActionOverdue(a) && <ActionBadge status={a.status} overdue />}
                  </TableCell>
                  <TableCell>
                    <Link
                      to="/manage/committee/meetings/$meetingId"
                      params={{ meetingId: a.meetingId }}
                      className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                    >
                      {a.meetingTitle}
                    </Link>
                  </TableCell>
                  <TableCell>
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
                                data: { id: a.id, status: e.target.value as ActionStatus },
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
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <EmptyState title={tx("Nothing here")} body={tx("No follow-ups match this view.")} />
      )}
    </div>
  );
}
