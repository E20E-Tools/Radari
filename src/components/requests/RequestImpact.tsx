import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Network, Users } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { loadStewardship } from "@/lib/relation-data";
import { usedBy } from "@/lib/relations";
import { useFeature } from "@/lib/feature-provider";

/** For requests about an existing technology: who depends on it and which teams use it. */
export function RequestImpact({ itemId }: { itemId: string }) {
  const { tx } = useI18n();
  const { items } = useRadarStore();
  const depsOn = useFeature("dependencies").allowed;
  const stew = useQuery({
    queryKey: ["stewardship-relations"],
    queryFn: loadStewardship,
    enabled: depsOn,
    staleTime: 5 * 60_000,
  });
  const item = items.find((i) => i.id === itemId);
  if (!item) return null;
  const name = (id: string) => items.find((i) => i.id === id)?.name ?? id;
  const dependents = depsOn && stew.data ? usedBy(itemId, stew.data) : [];
  const sources = [...new Set(dependents.map((d) => d.source))];
  const teams = (item.teamsUsing ?? "")
    .split(/[,;\n]/)
    .map((t) => t.trim())
    .filter(Boolean);
  return (
    <section
      aria-label={tx("Impact at a glance")}
      className="rounded-xl border border-border bg-muted/40 p-4 text-sm"
      data-testid="request-impact"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-foreground">{tx("Impact at a glance")}</h3>
        <Link
          to="/tech/$itemId"
          params={{ itemId }}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary"
        >
          {tx("Open {name}", { name: item.name })} <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <dl className="mt-2 grid gap-2 sm:grid-cols-2">
        <div className="flex gap-2">
          <Network className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <dt className="text-xs text-muted-foreground">{tx("Technologies linked to it")}</dt>
            <dd className="text-foreground">
              {!depsOn
                ? tx("Dependency map is off")
                : stew.isLoading
                  ? tx("Loading…")
                  : sources.length
                    ? `${sources.length} · ${sources.slice(0, 5).map(name).join(", ")}${sources.length > 5 ? "…" : ""}`
                    : tx("None recorded")}
            </dd>
          </div>
        </div>
        <div className="flex gap-2">
          <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <dt className="text-xs text-muted-foreground">{tx("Teams using it")}</dt>
            <dd className="text-foreground">
              {teams.length ? teams.slice(0, 6).join(", ") : tx("None recorded")}
            </dd>
          </div>
        </div>
      </dl>
    </section>
  );
}
