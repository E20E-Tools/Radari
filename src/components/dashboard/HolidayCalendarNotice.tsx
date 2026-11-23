import { Link } from "@tanstack/react-router";
import { CalendarClock } from "lucide-react";
import { useRequestSla } from "@/components/requests/use-request-sla";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { holidayCoverage } from "@/lib/public-holidays";
import { riyadhDay } from "@/lib/request-sla";

/** Dashboard reminder when the public-holiday calendar runs out within six months. */
export function HolidayCalendarNotice() {
  const { tx } = useI18n();
  const sla = useRequestSla();
  if (!sla) return null;
  const today = new Date(riyadhDay(Date.now()) * 86_400_000).toISOString().slice(0, 10);
  const { lastDay, short } = holidayCoverage(sla.holidays ?? [], today);
  if (!short) return null;
  return (
    <p
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground"
    >
      <CalendarClock className="size-4 shrink-0 text-warning" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {lastDay
          ? tx("The public-holiday calendar ends on {date}.", {
              date: formatDate(`${lastDay}T12:00:00`),
            })
          : tx("No public holidays are listed.")}{" "}
        {tx("Add the next official holidays so request targets skip them.")}
      </span>
      <Link
        to="/manage"
        search={{ section: "requests-review" }}
        hash="public-holidays"
        className="font-medium text-primary underline-offset-4 hover:underline"
      >
        {tx("Open public holidays")}
      </Link>
    </p>
  );
}
