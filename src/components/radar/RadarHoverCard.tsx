import { useI18n } from "@/lib/i18n";
import { VB, type PlottedBlip } from "@/lib/radar-geometry";
import {
  indicatorLabels,
  visibleKinds,
  type BlipIndicators,
  type IndicatorGroup,
} from "@/lib/radar-indicators";
import { RELATION_LABEL, type linksFor } from "@/lib/radar-relations";
import { CHANGE_KINDS } from "@/components/radar/change-kinds";

/** Hover card for the hovered technology; markup unchanged from RadarChart. */
export function RadarHoverCard({
  hover,
  hoverLinks,
  relatedIds,
  blips,
  indicators,
  shown,
}: {
  hover: PlottedBlip;
  hoverLinks: ReturnType<typeof linksFor>;
  relatedIds: Set<string>;
  blips: PlottedBlip[];
  indicators: Map<string, BlipIndicators>;
  shown: Record<IndicatorGroup, boolean>;
}) {
  const { t, tx } = useI18n();
  return (
    <div
      aria-hidden="true"
      className={`radar-tooltip pointer-events-none absolute z-10 rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-lg ${
        relatedIds.size > 0 ? "start-2 top-2 max-w-[16rem]" : "-translate-x-1/2 -translate-y-full"
      }`}
      style={
        // With relationship lines the card moves to the corner so it never covers them.
        relatedIds.size > 0
          ? undefined
          : {
              left: `${((hover.x - VB.x) / VB.w) * 100}%`,
              top: `${((hover.y - VB.y - 16) / VB.h) * 100}%`,
            }
      }
    >
      <div className="font-semibold text-popover-foreground">
        {hover.index}. {hover.item.name ?? ""}
      </div>
      <div className="text-muted-foreground">
        {t(`ring.${hover.item.ring}` as never)} · {t(`status.${hover.item.status}` as never)}
        {hover.item.badge && ` · ${hover.item.badge ?? ""}`}
      </div>
      {(() => {
        const ind = indicators.get(hover.item.id);
        const labels = ind
          ? indicatorLabels(visibleKinds(ind, shown).filter((k) => !CHANGE_KINDS.has(k)))
          : [];
        return labels.length ? (
          <div className="mt-0.5 text-muted-foreground">{labels.map((l) => tx(l)).join(" · ")}</div>
        ) : null;
      })()}
      {hoverLinks.length > 0 && (
        <div className="mt-1.5 border-t border-border pt-1.5">
          <div className="font-medium text-popover-foreground">
            {relatedIds.size === 1
              ? tx("1 related technology")
              : tx("{n} related technologies", { n: relatedIds.size })}
          </div>
          {Object.entries(
            hoverLinks.reduce<Record<string, string[]>>((acc, l) => {
              const other = blips.find((x) => x.item.id === l.other)?.item;
              const name = (other?.name ?? "") || l.other;
              const key = tx(RELATION_LABEL[l.type][l.direction]);
              (acc[key] ??= []).push(name);
              return acc;
            }, {}),
          ).map(([label, names]) => (
            <div key={label} className="mt-0.5 text-muted-foreground">
              {label.charAt(0).toUpperCase() + label.slice(1)}: {names.join(", ")}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
