import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { loadStewardship } from "@/lib/relation-data";
import { usedBy } from "@/lib/relations";
export function UsedBy({ itemId }: { itemId: string }) {
  const { hasRole } = useAuth();
  const { tx } = useI18n();
  const { items } = useRadarStore();
  const query = useQuery({ queryKey: ["stewardship"], queryFn: loadStewardship, enabled: hasRole });
  if (!hasRole) return null;
  const rows = usedBy(itemId, query.data ?? []);
  return (
    <section className="mt-6 text-sm">
      <h3 className="font-semibold">{tx("Used by")}</h3>
      {query.isPending ? (
        <p>…</p>
      ) : query.isError ? (
        <p role="alert">{tx("Unable to load relations")}</p>
      ) : (
        <ul>
          {rows.map((r) => {
            const item = items.find((i) => i.id === r.source);
            return (
              <li key={`${r.source}:${r.type}`} className="mt-2">
                {(item?.name ?? "") || r.source} —{" "}
                {tx(
                  (
                    {
                      depends_on: "depends on it",
                      replaces: "replaces it",
                      integrates_with: "integrates with it",
                    } as const
                  )[r.type],
                )}
                {r.note && ` · ${r.note}`}
              </li>
            );
          })}
          {!rows.length && <li className="text-muted-foreground">{tx("No incoming relations")}</li>}
        </ul>
      )}
    </section>
  );
}
