import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GovBoard } from "@/lib/gov.functions";

type Ev = {
  date: string;
  kind: "meeting" | "deadline" | "action";
  title: string;
  meeting?: string;
};
const KIND = {
  meeting: { label: "Meeting", cls: "bg-primary text-primary-foreground" },
  deadline: {
    label: "Item deadline",
    cls: "bg-warning/20 text-[oklch(0.45_0.12_70)] dark:text-warning",
  },
  action: {
    label: "Action due",
    cls: "bg-[oklch(0.6_0.12_250/0.15)] text-[oklch(0.42_0.12_250)] dark:text-[oklch(0.8_0.1_250)]",
  },
} as const;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const key = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Month view of meetings, open item deadlines and action due dates (local time). */
export function CommitteeCalendar({ board }: { board: GovBoard }) {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const events = useMemo(() => {
    const out: Ev[] = [];
    for (const m of board.meetings)
      out.push({
        date: key(new Date(m.scheduled_at)),
        kind: "meeting",
        title: m.title,
        meeting: m.id,
      });
    for (const i of board.items)
      if (i.due_at && !["decided", "closed", "withdrawn"].includes(i.status as string))
        out.push({
          date: key(new Date(i.due_at)),
          kind: "deadline",
          title: `GOV-${i.ref} ${i.title}`,
        });
    for (const a of board.actions)
      if (a.due_on && a.status !== "done")
        out.push({ date: a.due_on.slice(0, 10), kind: "action", title: a.title });
    return out;
  }, [board]);
  const first = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) => {
    const n = i - first + 1;
    return n >= 1 && n <= days ? new Date(month.getFullYear(), month.getMonth(), n) : null;
  });
  const today = key(new Date());
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  return (
    <section
      aria-labelledby="gov-cal"
      className="rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 id="gov-cal" className="font-display text-base font-semibold">
          {month.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
        </h3>
        <span className="ms-auto flex gap-1">
          <Button size="icon" variant="ghost" aria-label="Previous month" onClick={() => shift(-1)}>
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}
          >
            Today
          </Button>
          <Button size="icon" variant="ghost" aria-label="Next month" onClick={() => shift(1)}>
            <ChevronRight className="size-4" />
          </Button>
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] table-fixed border-collapse text-sm">
          <thead>
            <tr>
              {DAYS.map((d) => (
                <th
                  key={d}
                  scope="col"
                  className="pb-1 text-start text-xs font-medium text-muted-foreground"
                >
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: cells.length / 7 }, (_, w) => (
              <tr key={w}>
                {cells.slice(w * 7, w * 7 + 7).map((d, i) => {
                  const k = d ? key(d) : "";
                  const list = d ? events.filter((e) => e.date === k) : [];
                  return (
                    <td key={i} className="h-24 border border-border align-top">
                      {d && (
                        <div className="flex h-full flex-col gap-1 p-1">
                          <span
                            className={`self-start rounded px-1 text-xs tabular-nums ${k === today ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground"}`}
                          >
                            {d.getDate()}
                          </span>
                          {list.slice(0, 3).map((e, n) =>
                            e.meeting ? (
                              <Link
                                key={n}
                                to="/manage/committee"
                                search={{ tab: "meetings", meeting: e.meeting }}
                                className={`min-h-6 truncate rounded px-1.5 py-1 text-xs font-medium ${KIND[e.kind].cls}`}
                                title={e.title}
                              >
                                {e.title}
                              </Link>
                            ) : (
                              <span
                                key={n}
                                className={`min-h-6 truncate rounded px-1.5 py-1 text-xs font-medium ${KIND[e.kind].cls}`}
                                title={`${KIND[e.kind].label}: ${e.title}`}
                              >
                                {e.title}
                              </span>
                            ),
                          )}
                          {list.length > 3 && (
                            <span className="text-xs text-muted-foreground">
                              +{list.length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
        {(Object.keys(KIND) as (keyof typeof KIND)[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className={`inline-block size-3 rounded ${KIND[k].cls}`} aria-hidden />
            {KIND[k].label}
          </span>
        ))}
      </p>
    </section>
  );
}
