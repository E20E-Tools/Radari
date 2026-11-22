import { useI18n } from "@/lib/i18n";
import type { RadarItem } from "@/lib/radar-types";

/** Key facts beside the technology overview; blank fields say "Not recorded" rather than hiding. */
export function AtAGlance({ item }: { item: RadarItem }) {
  const { tx, fmtDate } = useI18n();
  const last = item.history?.[item.history.length - 1]?.date;
  const review = item.nextReviewDate;
  const overdue = !!review && review < new Date().toISOString().slice(0, 10);
  const rows: [string, string | undefined, (string | undefined)?][] = [
    [tx("Owner"), item.techChampion],
    [tx("Teams using it"), item.teamsUsing],
    [tx("Cybersecurity"), item.securityStatus],
    [tx("Licence"), item.license],
    [tx("Next review"), review ? fmtDate(review) : undefined, overdue ? tx("overdue") : undefined],
    [tx("Last change"), last ? fmtDate(last) : undefined],
  ];
  return (
    <section aria-label={tx("At a glance")} className="rounded-xl border border-border p-4 text-sm">
      <h2 className="text-sm font-semibold text-foreground">{tx("At a glance")}</h2>
      <dl className="mt-2 space-y-2">
        {rows.map(([label, value, note]) => (
          <div key={label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={`break-words ${value ? "text-foreground" : "text-muted-foreground"}`}>
              {value?.trim() ? value : tx("Not recorded")}
              {note && (
                <span className="ms-1.5 rounded-full bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
                  {note}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
