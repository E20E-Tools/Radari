import { Database, Server, ShieldCheck, Tag, Wrench, type LucideIcon } from "lucide-react";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { RINGS, type QuadrantId, type RingId } from "@/lib/radar-types";

import { type CSSProperties } from "react";

import { type FilterState } from "@/lib/radar-filters";

export type { FilterState };

const QUADRANT_ICONS: Record<string, LucideIcon> = {
  platforms: Server,
  languages: ShieldCheck,
  tools: Wrench,
  data: Database,
};

const chipBase =
  "radar-filter-control h-auto min-h-8 justify-start gap-1.5 whitespace-normal rounded-md border px-2.5 py-1 text-[13px] font-medium shadow-none";

// Captions match the chips they introduce in size, shape and colour, and carry the same animated tone.
const labelChip =
  "radar-filter-label radar-filter-control pointer-events-none inline-flex h-auto min-h-8 shrink-0 select-none items-center justify-center justify-self-start gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-[13px] font-medium shadow-none";

export function RadarFilters({
  value,
  onChange,
}: {
  value: FilterState;
  onChange: (v: FilterState) => void;
}) {
  const { t } = useI18n();
  const { categories } = useRadarStore();
  const catLabel = useCategoryLabel();

  // The section caption drifts through the saved section colours so it matches the radar.
  const tone = (i: number, fallback: string) => categories[i]?.color ?? fallback;
  const quadrantTone = {
    "--label-tone-1": tone(0, "var(--color-primary)"),
    "--label-tone-2": tone(1, "var(--ring-trial)"),
    "--label-tone-3": tone(2, "var(--ring-assess)"),
    "--label-tone-4": tone(3, "var(--ring-hold)"),
  } as CSSProperties;

  const toggleQuadrant = (q: QuadrantId) =>
    onChange({ ...value, quadrant: value.quadrant === q ? "all" : q });
  const toggleRing = (r: RingId) => onChange({ ...value, ring: value.ring === r ? "all" : r });

  return (
    <div
      role="group"
      aria-label={`${t("quadrant")} / ${t("ring")}`}
      className="flex flex-col gap-2"
    >
      <div className="grid gap-1.5 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:items-center">
        <span data-tone="quadrant" className={labelChip} style={quadrantTone}>
          {t("quadrant")}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {categories.map(({ id: q }) => {
            const Icon = QUADRANT_ICONS[q] ?? Tag;
            const active = value.quadrant === q;
            return (
              <Button
                variant="outline"
                key={q}
                onClick={() => toggleQuadrant(q)}
                aria-pressed={active}
                aria-label={catLabel(q)}
                title={catLabel(q)}
                className={chipBase}
              >
                <Icon className="size-3.5" />
                <span>{catLabel(q)}</span>
              </Button>
            );
          })}
          <span aria-hidden="true" className="mx-1 hidden h-5 w-px shrink-0 bg-border sm:block" />
          <span data-tone="ring" className={labelChip}>
            {t("ring")}
          </span>
          {RINGS.map((r) => {
            const active = value.ring === r;
            return (
              <Button
                variant="outline"
                key={r}
                onClick={() => toggleRing(r)}
                aria-pressed={active}
                aria-label={t(`ring.${r}` as never)}
                title={t(`ring.${r}` as never)}
                className={chipBase}
                data-ring={r}
              >
                <span className="radar-control-dot size-2.5 shrink-0 rounded-full" />
                <span>{t(`ring.${r}` as never)}</span>
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
