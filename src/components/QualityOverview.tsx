import { Link } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { usedBy } from "@/lib/relations";
import { completeness, completenessBySection, riskScore } from "@/lib/tech-quality";
import { useStewardshipAll } from "./use-stewardship-all";

const LEVEL = {
  high: "text-destructive",
  medium: "text-foreground",
  low: "text-muted-foreground",
};

/** Settings home: where to start — the riskiest technologies and the least complete ones. */
export function QualityOverview() {
  const { tx, tl } = useI18n();
  const { items, categories } = useRadarStore();
  const stew = useStewardshipAll(true);
  if (!stew.data || !items.length) return null;
  const rows = stew.data as {
    item_id: string;
    owner_team?: string;
    owner_user_id?: string | null;
  }[];
  const scored = items.map((i) => {
    const s = rows.find((r) => r.item_id === i.id);
    const ownerless =
      !(s?.owner_team ?? "").trim() && !(i.techChampion ?? "").trim() && !s?.owner_user_id;
    const dependents = new Set(usedBy(i.id, stew.data).map((d) => d.source)).size;
    return { item: i, risk: riskScore(i, { ownerless, dependents }), data: completeness(i) };
  });
  const riskiest = [...scored]
    .filter((x) => x.risk.score > 0)
    .sort((a, b) => b.risk.score - a.risk.score)
    .slice(0, 10);
  const leastComplete = [...scored]
    .filter((x) => x.data.percent < 100)
    .sort((a, b) => a.data.percent - b.data.percent)
    .slice(0, 10);
  const sections = completenessBySection(items);
  const sectionName = (id: string) => categories.find((c) => c.id === id)?.name ?? id;
  const avg = Math.round(scored.reduce((s, x) => s + x.data.percent, 0) / scored.length);
  return (
    <section
      aria-labelledby="ov-quality"
      className="grid min-w-0 gap-4 lg:grid-cols-2 [&>*]:min-w-0"
      data-testid="quality-overview"
    >
      <h3 id="ov-quality" className="sr-only">
        {tx("Risk and data quality")}
      </h3>
      <div className="rounded-xl border border-border bg-card p-5">
        <h4 className="font-display text-base font-semibold">{tx("Highest risk")}</h4>
        <p className="text-xs text-muted-foreground">
          {tx("Hold, security, overdue review, no owner and dependents add up.")}
        </p>
        {riskiest.length ? (
          <ol className="mt-3 space-y-1.5 text-sm">
            {riskiest.map((x) => (
              <li key={x.item.id} className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <Link
                    to="/tech/$itemId"
                    params={{ itemId: x.item.id }}
                    className="font-medium text-primary hover:underline"
                  >
                    {x.item.name}
                  </Link>
                  <span className="block truncate text-xs text-muted-foreground">
                    {x.risk.factors.map((f) => tl(f.label)).join(" · ")}
                  </span>
                </span>
                <span className={`shrink-0 text-xs font-semibold ${LEVEL[x.risk.level]}`}>
                  {x.risk.score}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">{tx("Nothing needs attention.")}</p>
        )}
      </div>
      <div className="rounded-xl border border-border bg-card p-5">
        <h4 className="font-display text-base font-semibold">{tx("Least complete information")}</h4>
        <p className="text-xs text-muted-foreground">
          {tx("Average across the radar: {n}% complete.", { n: avg })}
        </p>
        {leastComplete.length ? (
          <ol className="mt-3 space-y-1.5 text-sm">
            {leastComplete.map((x) => (
              <li key={x.item.id} className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <Link
                    to="/tech/$itemId"
                    params={{ itemId: x.item.id }}
                    className="font-medium text-primary hover:underline"
                  >
                    {x.item.name}
                  </Link>
                  <span className="block truncate text-xs text-muted-foreground">
                    {tx("Missing: {list}", { list: x.data.missing.map((m) => tl(m)).join(", ") })}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-foreground">
                  {x.data.percent}%
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">{tx("Everything is complete.")}</p>
        )}
      </div>
      <div
        className="min-w-0 rounded-xl border border-border bg-card p-5 lg:col-span-2"
        data-testid="section-completeness"
      >
        <h4 className="font-display text-base font-semibold">{tx("Completeness by section")}</h4>
        <p className="text-xs text-muted-foreground">
          {tx("Least complete first. Numbers show how many technologies are missing each field.")}
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">{tx("Section")}</th>
                <th className="py-1 pr-3 text-right font-medium">{tx("Complete")}</th>
                <th className="py-1 pr-3 text-right font-medium">{tx("No owner")}</th>
                <th className="py-1 pr-3 text-right font-medium">{tx("No licence")}</th>
                <th className="py-1 pr-3 text-right font-medium">{tx("No review date")}</th>
                <th className="py-1 text-right font-medium">{tx("No security status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sections.map((sec) => (
                <tr key={sec.id}>
                  <td className="py-1.5 pr-3">
                    <Link
                      to="/technologies"
                      search={{ section: sec.id }}
                      className="font-medium text-primary hover:underline"
                    >
                      {sectionName(sec.id)}
                    </Link>
                    <span className="ml-1 text-xs text-muted-foreground">({sec.count})</span>
                  </td>
                  <td
                    data-label={tx("Complete")}
                    className="py-1.5 pr-3 text-right tabular-nums font-semibold"
                  >
                    {sec.percent}%
                  </td>
                  <td data-label={tx("No owner")} className="py-1.5 pr-3 text-right tabular-nums">
                    {sec.missing.owner}
                  </td>
                  <td data-label={tx("No licence")} className="py-1.5 pr-3 text-right tabular-nums">
                    {sec.missing.licence}
                  </td>
                  <td
                    data-label={tx("No review date")}
                    className="py-1.5 pr-3 text-right tabular-nums"
                  >
                    {sec.missing.review}
                  </td>
                  <td
                    data-label={tx("No security status")}
                    className="py-1.5 text-right tabular-nums"
                  >
                    {sec.missing.security}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
