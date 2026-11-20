import { useState } from "react";
import { toast } from "sonner";
import { SettingsCard } from "@/components/manage/settings-ui";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { RadarChart } from "@/components/RadarChart";
import { locate } from "@/lib/radar-geometry";
import { useBlips } from "@/lib/radar-geometry";
import { RINGS } from "@/lib/radar-types";

export function PositioningSection() {
  const { t, tx, tl } = useI18n();
  const { items, categories, upsert } = useRadarStore();
  const blips = useBlips(items);
  const [arranging, setArranging] = useState(false);
  // Awaited, one write at a time: each keeps the editor's role/quadrant checks server-side,
  // and the outcome is reported only after every write settles.
  const autoArrange = async () => {
    if (arranging) return;
    setArranging(true);
    let ok = 0;
    let failed = 0;
    try {
      for (const i of items) {
        if (!i.pos) continue;
        if (await upsert({ ...i, pos: undefined }, { source: "layout" })) ok++;
        else failed++;
      }
    } finally {
      setArranging(false);
    }
    if (failed)
      toast.error(tx("{ok} re-arranged · {failed} not changed (see messages).", { ok, failed }));
    else toast.success(ok ? `${ok} re-arranged.` : tx("Nothing to re-arrange."));
  };

  return (
    <SettingsCard
      layout="stack"
      title={tx("Position on the radar")}
      description={tx(
        "Drag a technology and drop it; its ring and category follow where you drop it.",
      )}
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => void autoArrange()}
          disabled={arranging}
          aria-busy={arranging}
          type="button"
        >
          {arranging ? tx("Arranging…") : tx("Auto-arrange")}
        </Button>
      }
    >
      <div className="mx-auto max-w-2xl">
        <RadarChart
          blips={blips}
          onSelect={() => {}}
          onMove={(item, x, y) => {
            const { ring, quadrant } = locate(x, y, categories);
            void upsert(
              { ...item, pos: { x, y }, ring, quadrant: quadrant || item.quadrant },
              { source: "layout" },
            );
          }}
        />
      </div>

      {/* Keyboard-accessible alternative to drag-and-drop: pick ring/section from lists. */}
      <details className="mt-4 rounded-lg border border-border px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-foreground">
          {tx("Position with the keyboard (no dragging)")}
        </summary>
        <p className="mt-1 text-xs text-muted-foreground">
          {tx(
            "Pick the ring and section for each technology from the lists; the change saves immediately and the position is re-arranged automatically.",
          )}
        </p>
        <ul className="mt-3 space-y-2">
          {items.map((i) => (
            <li
              key={i.id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-background/50 px-3 py-2"
            >
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-card-foreground">
                {i.name}
              </span>
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                {tx("Ring")}
                <select
                  className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                  value={i.ring}
                  aria-label={`${tl("Ring for")} ${i.name}`}
                  onChange={(e) =>
                    void upsert(
                      { ...i, ring: e.target.value as typeof i.ring, pos: undefined },
                      {
                        reason: "Keyboard positioning",
                        source: "layout",
                      },
                    )
                  }
                >
                  {RINGS.map((r) => (
                    <option key={r} value={r}>
                      {t(`ring.${r}` as never)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1 text-xs text-muted-foreground">
                {tx("Section")}
                <select
                  className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                  value={i.quadrant}
                  aria-label={`${tl("Section for")} ${i.name}`}
                  onChange={(e) =>
                    void upsert(
                      { ...i, quadrant: e.target.value, pos: undefined },
                      {
                        reason: "Keyboard positioning",
                        source: "layout",
                      },
                    )
                  }
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </li>
          ))}
        </ul>
      </details>
    </SettingsCard>
  );
}
