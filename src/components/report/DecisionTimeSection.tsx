import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { requestsQueryOptions } from "@/lib/requests-query";
import { decisionTimes, type DecisionTimeRow } from "@/lib/decision-time";

const KIND: Record<string, string> = {
  all: "All requests",
  add: "New technology",
  move: "Move",
  edit: "Edit",
  remove: "Remove",
};

/** Report → Decision time: where requests wait (admins; uses the request list they already see). */
export function DecisionTimeSection() {
  const { tx } = useI18n();
  const q = useQuery(requestsQueryOptions(true));
  if (q.isError)
    return (
      <p role="alert" className="text-sm text-destructive">
        {tx("Could not load requests.")}
      </p>
    );
  if (!q.data) return <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>;
  const rep = decisionTimes(q.data);
  const d = (n: number | null) =>
    n === null ? "–" : tx("{n} d", { n: n < 10 ? n.toFixed(1) : Math.round(n) });
  const month = (k: string) =>
    new Date(`${k}-01T00:00:00Z`).toLocaleDateString("en-GB", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const Table = ({
    rows,
    label,
    name,
  }: {
    rows: DecisionTimeRow[];
    label: string;
    name: (k: string) => string;
  }) => (
    <table className="table-stack w-full text-sm">
      <thead className="text-left text-xs text-muted-foreground">
        <tr>
          <th className="py-1 pr-3 font-medium">{label}</th>
          <th className="py-1 pr-3 text-right font-medium">{tx("Decided")}</th>
          <th className="py-1 pr-3 text-right font-medium">{tx("Submit to decision")}</th>
          <th className="py-1 text-right font-medium">{tx("Approval to published")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="py-1.5 pr-3">{name(r.key)}</td>
            <td className="py-1.5 pr-3 text-right tabular-nums">{r.decided}</td>
            <td className="py-1.5 pr-3 text-right tabular-nums">{d(r.toDecision)}</td>
            <td className="py-1.5 text-right tabular-nums">{d(r.toPublish)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="space-y-4" data-testid="decision-time">
      <p className="text-sm text-muted-foreground">
        {tx(
          "Median days. Submit to decision covers review; approval to published is the wait before the radar changes.",
        )}
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          [tx("Submit to decision"), d(rep.overall.toDecision)],
          [tx("Approval to published"), d(rep.overall.toPublish)],
          [tx("Open requests (median age)"), `${rep.open.count} · ${d(rep.open.medianAge)}`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <section className="rounded-lg border border-border bg-card p-4">
        <h3 className="mb-2 font-semibold">{tx("By request type")}</h3>
        {rep.byKind.length ? (
          <Table rows={rep.byKind} label={tx("Type")} name={(k) => tx(KIND[k] ?? k)} />
        ) : (
          <p className="text-sm">{tx("No decided requests yet.")}</p>
        )}
      </section>
      <section className="rounded-lg border border-border bg-card p-4">
        <h3 className="mb-2 font-semibold">{tx("By month of decision")}</h3>
        <Table rows={rep.byMonth} label={tx("Month")} name={month} />
      </section>
      {rep.open.oldest.length > 0 && (
        <section className="rounded-lg border border-border bg-card p-4">
          <h3 className="mb-2 font-semibold">{tx("Waiting longest")}</h3>
          <ul className="divide-y divide-border text-sm">
            {rep.open.oldest.map((o) => (
              <li key={o.id} className="flex justify-between gap-3 py-1.5">
                <Link
                  to="/requests/$requestId"
                  params={{ requestId: o.id }}
                  className="font-medium text-primary hover:underline"
                >
                  {o.name || tx("Request")}
                </Link>
                <span className="tabular-nums text-muted-foreground">{d(o.days)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
