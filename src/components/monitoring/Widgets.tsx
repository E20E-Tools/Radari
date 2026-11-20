import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { RANGES } from "./shared";

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold text-foreground">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

export function Bars({
  data,
  caption,
  unit,
}: {
  data: { label: string; value: number | null }[];
  caption: string;
  unit: string;
}) {
  const { tl, tx } = useI18n();
  const max = Math.max(1, ...data.map((d) => d.value ?? 0));
  if (!data.length)
    return <p className="text-sm text-muted-foreground">{tx("No data in this range.")}</p>;
  return (
    <>
      <div className="flex h-24 items-end gap-0.5" aria-hidden="true">
        {data.map((d) => (
          <div
            key={d.label}
            title={`${d.label}: ${d.value ?? "—"}${unit}`}
            className={
              d.value === null ? "flex-1 rounded-t bg-muted" : "flex-1 rounded-t bg-primary"
            }
            style={{
              height: `${d.value === null ? 4 : Math.max(4, ((d.value ?? 0) / max) * 100)}%`,
            }}
          />
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>{caption}</caption>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <th scope="row">{tl(d.label)}</th>
                <td>{d.value === null ? tx("no data") : `${d.value}${unit}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function RangeButtons({ days, setDays }: { days: number; setDays: (d: number) => void }) {
  const { tx } = useI18n();
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={tx("Time range")}>
      {RANGES.map(([label, d]) => (
        <Button
          key={d}
          size="sm"
          variant={days === d ? "default" : "outline"}
          aria-pressed={days === d}
          onClick={() => setDays(d)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

/* ---------------- Services ---------------- */
