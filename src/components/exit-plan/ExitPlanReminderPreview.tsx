import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { BellRing } from "lucide-react";
import { previewExitPlanReminders } from "@/lib/exit-plan-tracking.functions";

/** Admin-only, read-only preview of this week's exit-plan reminders. Sends nothing. */
export function ExitPlanReminderPreview() {
  const load = useServerFn(previewExitPlanReminders);
  const q = useQuery({ queryKey: ["exit-plan-reminder-preview"], queryFn: () => load() });
  if (q.isError || !q.data || "pending" in q.data) return null;
  const { reminders, deliveryReleased } = q.data;
  return (
    <section
      aria-labelledby="exit-reminders-title"
      className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm"
    >
      <h2 id="exit-reminders-title" className="flex items-center gap-2 text-base font-semibold">
        <BellRing className="size-4 text-muted-foreground" aria-hidden />
        Exit plan reminders this week
        <span className="text-sm font-normal text-muted-foreground">({reminders.length})</span>
      </h2>
      <p className="text-xs text-muted-foreground">
        {deliveryReleased
          ? "Owners get an in-app reminder when the weekly job runs."
          : "Preview only: reminders are held until live delivery is released."}
      </p>
      {reminders.length === 0 ? (
        <p className="text-muted-foreground">No exit plan has a step due or overdue.</p>
      ) : (
        <ul className="divide-y divide-border">
          {reminders.map((r) => (
            <li key={r.planId} className="flex items-center justify-between gap-2 py-1.5">
              <Link
                to="/tech/$itemId"
                params={{ itemId: r.itemId }}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {r.name}
              </Link>
              <span className="text-xs text-muted-foreground">
                {r.overdueSteps > 0
                  ? `${r.overdueSteps} overdue`
                  : r.dueSteps > 0
                    ? `${r.dueSteps} due this week`
                    : "Target date passed"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
