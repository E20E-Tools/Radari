import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useI18n, type UiText } from "@/lib/i18n";
import { RINGS, RING_COLOR_VAR } from "@/lib/radar-types";
import {
  INDICATOR_GROUPS,
  INDICATOR_KINDS,
  type IndicatorGroup,
  type IndicatorKind,
  type IndicatorSettings,
} from "@/lib/radar-indicators";
import type { RadarStyleId } from "@/lib/radar-style";
import { RingShape } from "./styles/RingShape";
import { IndicatorIcon } from "./BlipIndicators";

const GROUP_LABEL: Record<IndicatorGroup, UiText> = {
  change: "Changes",
  review: "Reviews",
  security: "Security",
  licence: "Licence",
};

/** Collapsible legend: ring key, indicator meanings with live counts and quick filters. */
export function RadarLegend({
  styleId,
  counts,
  shown,
  onToggleGroup,
  activeKind,
  onSelectKind,
}: {
  styleId: RadarStyleId;
  counts: Record<IndicatorKind, number>;
  shown: IndicatorSettings;
  onToggleGroup: (g: IndicatorGroup) => void;
  activeKind: IndicatorKind | null;
  onSelectKind: (k: IndicatorKind | null) => void;
}) {
  const { t, tx } = useI18n();
  const [open, setOpen] = useState(false);
  const id = "radar-legend-panel";
  return (
    <div
      data-tour="legend"
      className="mt-2 rounded-lg border border-border bg-card/60 text-xs print:hidden"
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2 font-semibold text-foreground"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          {tx("Legend")}
          {activeKind && (
            <span className="ms-2 font-normal text-muted-foreground">
              ·{" "}
              {tx("highlighting {name}", {
                name: tx(INDICATOR_KINDS.find((k) => k.kind === activeKind)?.label ?? "Legend"),
              })}
            </span>
          )}
        </span>
        <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={id} className="space-y-3 border-t border-border px-3 py-3">
          <ul className="flex flex-wrap gap-3" aria-label={tx("Rings")}>
            {RINGS.map((ring) => (
              <li key={ring} className="flex items-center gap-1.5 text-foreground">
                <svg viewBox="-10 -10 20 20" className="size-4" aria-hidden="true">
                  {styleId === "blueprint" ? (
                    <RingShape
                      ring={ring}
                      r={6}
                      fill={RING_COLOR_VAR[ring]}
                      stroke="var(--color-foreground)"
                      strokeWidth={0.8}
                    />
                  ) : (
                    <circle r={6} fill={RING_COLOR_VAR[ring]} />
                  )}
                </svg>
                {t(`ring.${ring}` as never)}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2" role="group" aria-label={tx("Indicator groups")}>
            {INDICATOR_GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={shown[g]}
                onClick={() => onToggleGroup(g)}
                className={`rounded-full border px-2.5 py-1 ${shown[g] ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
              >
                {tx(GROUP_LABEL[g])}
              </button>
            ))}
          </div>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={tx("Highlight technologies needing attention")}
          >
            {INDICATOR_KINDS.filter((k) => shown[k.group]).map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                aria-pressed={activeKind === kind}
                disabled={counts[kind] === 0 && activeKind !== kind}
                onClick={() => onSelectKind(activeKind === kind ? null : kind)}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 disabled:opacity-50 ${activeKind === kind ? "border-primary bg-primary/10" : "border-border"}`}
              >
                <IndicatorIcon kind={kind} />
                <span className="text-foreground">
                  {tx(label)} · {counts[kind]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
