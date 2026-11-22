import { Activity, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { usedBy } from "@/lib/relations";
import type { RadarItem } from "@/lib/radar-types";
import { completeness, riskScore } from "@/lib/tech-quality";
import { useStewardshipAll } from "./use-stewardship-all";

const LEVEL = {
  high: "bg-destructive/15 text-destructive",
  medium: "bg-amber-500/15 text-foreground",
  low: "bg-primary/15 text-foreground",
};

/** Risk (with reasons) for signed-in people; data completeness for people who can edit. */
export function TechHealthCard({
  item,
  canEdit,
  onEdit,
}: {
  item: RadarItem;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const { user } = useAuth();
  const { tx, tl } = useI18n();
  const stew = useStewardshipAll(!!user);
  if (!user || !stew.data) return null;
  const row = stew.data.find((s) => s.item_id === item.id) as
    { owner_team?: string; owner_user_id?: string | null } | undefined;
  const ownerless =
    !(row?.owner_team ?? "").trim() && !(item.techChampion ?? "").trim() && !row?.owner_user_id;
  const dependents = new Set(usedBy(item.id, stew.data).map((d) => d.source)).size;
  const risk = riskScore(item, { ownerless, dependents });
  const data = completeness(item);
  return (
    <section
      aria-label={tx("Health")}
      className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm"
      data-testid="tech-health"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold text-foreground">
            <Activity className="size-4 text-muted-foreground" aria-hidden="true" />
            {tx("Risk")}
          </h3>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${LEVEL[risk.level]}`}>
            {tx("{level} · {score}/100", { level: tl(risk.level), score: risk.score })}
          </span>
        </div>
        {risk.factors.length ? (
          <ul className="mt-1 list-disc ps-5 text-xs text-muted-foreground">
            {risk.factors.map((f) => (
              <li key={f.label}>{tl(f.label)}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">{tx("Nothing needs attention.")}</p>
        )}
      </div>
      {canEdit && (
        <div className="border-t border-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-semibold text-foreground">
              <ClipboardList className="size-4 text-muted-foreground" aria-hidden="true" />
              {tx("Information complete")}
            </h3>
            <span className="text-xs font-medium text-foreground">{data.percent}%</span>
          </div>
          <div
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={data.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={tx("Information complete")}
          >
            <div className="h-full bg-primary" style={{ width: `${data.percent}%` }} />
          </div>
          {data.missing.length > 0 && (
            <>
              <p className="mt-2 text-xs text-muted-foreground">
                {tx("Missing: {list}", { list: data.missing.map((m) => tl(m)).join(", ") })}
              </p>
              <Button size="sm" variant="outline" className="mt-2" onClick={onEdit}>
                {tx("Complete it")}
              </Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
