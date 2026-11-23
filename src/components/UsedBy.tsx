import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { loadStewardship } from "@/lib/relation-data";
import { RELATION_INFO, usedBy } from "@/lib/relations";
export function UsedBy({ itemId }: { itemId: string }) {
  const { hasRole } = useAuth();
  const { tx, tl } = useI18n();
  const { items } = useRadarStore();
  const query = useQuery({ queryKey: ["stewardship"], queryFn: loadStewardship, enabled: hasRole });
  if (!hasRole) return null;
  const rows = usedBy(itemId, query.data ?? []);
  return (
    <section className="mt-6 text-sm">
      <h3 className="font-semibold">{tx("Technologies that rely on it")}</h3>
      {query.isPending ? (
        <p className="mt-2 text-muted-foreground">{tx("Loading…")}</p>
      ) : query.isError ? (
        <p role="alert">{tx("Unable to load relations")}</p>
      ) : (
        <ul>
          {rows.map((r) => {
            const item = items.find((i) => i.id === r.source);
            return (
              <li key={`${r.source}:${r.type}`} className="mt-2">
                <Link
                  to="/tech/$itemId"
                  params={{ itemId: r.source }}
                  className="font-medium text-primary hover:underline"
                >
                  {(item?.name ?? "") || r.source}
                </Link>{" "}
                — {tl(`${RELATION_INFO[r.type].word} it`)}
                {r.note && ` · ${r.note}`}
              </li>
            );
          })}
          {!rows.length && (
            <li className="text-muted-foreground">{tx("No other technology relies on it yet.")}</li>
          )}
        </ul>
      )}
    </section>
  );
}
