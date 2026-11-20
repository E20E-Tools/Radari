import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RingPill } from "@/components/analyze/AnalyzePage";
import { focusLinks, type FocusLink, type MapEdge } from "@/lib/dependency-map";
import { useI18n } from "@/lib/i18n";
import type { RadarItem } from "@/lib/radar-types";
import { RELATION_INFO } from "@/lib/relations";
import { dependentsOf } from "@/lib/gov";

function LinkList({
  title,
  empty,
  links,
  nameOf,
  onFocus,
}: {
  title: string;
  empty: string;
  links: FocusLink[];
  nameOf: (id: string) => string;
  onFocus: (id: string) => void;
}) {
  const { tl } = useI18n();
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {tl(title)} <span className="font-normal">({links.length})</span>
      </h3>
      {links.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tl(empty)}</p>
      ) : (
        <ul className="space-y-2">
          {links.map((l) => (
            <li key={`${l.edge.source}:${l.edge.target}:${l.type}`}>
              <button
                type="button"
                onClick={() => onFocus(l.other)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-start transition-colors hover:border-foreground/40 focus-visible:ring-2 focus-visible:ring-ring/40"
                style={{
                  borderInlineStartWidth: 4,
                  borderInlineStartColor: RELATION_INFO[l.type].color,
                }}
              >
                <span className="block text-xs text-muted-foreground">{tl(l.label)}</span>
                <span className="block font-medium text-foreground">{nameOf(l.other)}</span>
                {l.note && <span className="block text-xs text-muted-foreground">{l.note}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * One technology at a time: what it uses on the left, what uses it on the right, and its
 * alternatives, integrations, replacements and conflicts underneath. Selecting a card refocuses.
 */
export function FocusView({
  item,
  edges,
  nameOf,
  onFocus,
  onBack,
}: {
  item: RadarItem;
  edges: readonly MapEdge[];
  nameOf: (id: string) => string;
  onFocus: (id: string) => void;
  onBack: () => void;
}) {
  const { tx } = useI18n();
  const f = focusLinks(item.id, edges);
  const impact = dependentsOf(
    item.id,
    edges.map((e) => ({ from: e.source, to: e.target, type: e.type })),
  );
  return (
    <div className="space-y-5 rounded-lg border border-border bg-card p-4">
      <Button type="button" variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {tx("Back to map")}
      </Button>
      <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <LinkList
          title="Uses"
          empty="It doesn't depend on, build on or belong to anything recorded."
          links={f.uses}
          nameOf={nameOf}
          onFocus={onFocus}
        />
        <div className="flex flex-col items-center gap-2 md:pt-6">
          <div
            className="hidden items-center gap-1 text-muted-foreground md:flex"
            aria-hidden="true"
          >
            <ArrowLeft className="size-4" />
            <span className="h-px w-6 bg-border" />
          </div>
          <div className="min-w-44 rounded-xl border-2 border-foreground bg-background px-4 py-3 text-center">
            <p className="text-lg font-semibold text-foreground">{item.name ?? item.id}</p>
            <div className="mt-1 flex justify-center">
              <RingPill ring={item.ring} />
            </div>
          </div>
          <div
            className="hidden items-center gap-1 text-muted-foreground md:flex"
            aria-hidden="true"
          >
            <span className="h-px w-6 bg-border" />
            <ArrowRight className="size-4" />
          </div>
        </div>
        <LinkList
          title="Used by"
          empty="Nothing recorded depends on it yet."
          links={f.usedBy}
          nameOf={nameOf}
          onFocus={onFocus}
        />
      </div>
      <section aria-label={tx("Impact if put on hold")} className="border-t border-border pt-4">
        <h3 className="text-sm font-semibold">{tx("Impact if put on hold or retired")}</h3>
        {impact.length ? (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              {tx("{n} technologies rely on it, directly or through others:", { n: impact.length })}
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {impact.map((d) => (
                <li key={d.id}>
                  <Button type="button" size="sm" variant="outline" onClick={() => onFocus(d.id)}>
                    {nameOf(d.id)}
                    <span className="text-xs text-muted-foreground">
                      {d.depth === 1 ? tx("direct") : tx("{n} steps away", { n: d.depth })}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            {tx("Nothing recorded relies on it.")}
          </p>
        )}
      </section>
      <div className="border-t border-border pt-4">
        <LinkList
          title="Related"
          empty="No alternatives, integrations, replacements or conflicts recorded."
          links={f.related}
          nameOf={nameOf}
          onFocus={onFocus}
        />
      </div>
    </div>
  );
}
