import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { requestDiff } from "@/lib/request-diff";
import type { TechnologyRequest } from "@/lib/technology-requests";

/** Admins, before deciding: what publishing this request changes on the radar. */
export function RequestBeforeAfter({ request }: { request: TechnologyRequest }) {
  const { tx } = useI18n();
  const { items, categories } = useRadarStore();
  const item = request.item_id ? items.find((i) => i.id === request.item_id) : undefined;
  const rows = requestDiff(
    request as never,
    item,
    (id) => categories.find((c) => c.id === id)?.name ?? id,
  );
  if (!rows.length) return null;
  return (
    <section
      aria-label={tx("What changes when published")}
      data-testid="request-before-after"
      className="rounded-xl border border-border bg-card p-4 text-sm"
    >
      <h3 className="font-semibold text-foreground">{tx("What changes when published")}</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 pr-3 font-medium">{tx("Field")}</th>
              <th className="py-1 pr-3 font-medium">{tx("Now")}</th>
              <th className="py-1 font-medium">{tx("After publishing")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border align-top">
            {rows.map((r) => (
              <tr key={r.field}>
                <td className="py-1.5 pr-3 font-medium">{tx(r.field)}</td>
                <td className="py-1.5 pr-3 whitespace-pre-wrap text-muted-foreground">
                  {r.before || "–"}
                </td>
                <td className="py-1.5 whitespace-pre-wrap text-foreground">{r.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
