import { useI18n } from "@/lib/i18n";
import type { Dispatch, SetStateAction } from "react";
import { ReportOptions } from "@/components/ReportOptions";
import { Button } from "@/components/ui/button";
import type { Category, RadarItem } from "@/lib/radar-types";

/** Pick individual technologies from the filtered matches (null = all matches). */
export function TechnologyPicker({
  matches,
  chosen,
  selected,
  setSelected,
  categories,
}: {
  matches: RadarItem[];
  chosen: RadarItem[];
  selected: string[] | null;
  setSelected: Dispatch<SetStateAction<string[] | null>>;
  categories: Category[];
}) {
  const { tx } = useI18n();
  return (
    <ReportOptions
      title={tx("Choose individual technologies")}
      summary={tx("{length} of {length2} selected", {
        length: chosen.length,
        length2: matches.length,
      })}
    >
      <section aria-label={tx("Choose technologies")}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold">{tx("Choose technologies")}</h3>
          <span className="text-sm text-muted-foreground">
            {tx("{length} matching · {length2} selected", {
              length: matches.length,
              length2: chosen.length,
            })}
          </span>
          <Button size="sm" variant="outline" className="ms-auto" onClick={() => setSelected(null)}>
            {tx("Select all matches")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
            {tx("Clear selection")}
          </Button>
        </div>
        <div className="grid max-h-52 gap-2 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
          {matches.map((item) => (
            <label
              key={item.id}
              className="flex min-w-0 items-start gap-2 rounded-md border border-border px-3 py-2 text-sm"
            >
              <input
                className="mt-1 shrink-0"
                type="checkbox"
                aria-label={tx("Include {name}", { name: item.name })}
                checked={selected === null || selected.includes(item.id)}
                onChange={(e) =>
                  setSelected((prev) => {
                    const ids = prev ?? matches.map((i) => i.id);
                    return e.target.checked
                      ? [...ids, item.id]
                      : ids.filter((id) => id !== item.id);
                  })
                }
              />
              <span className="min-w-0 break-words">
                {item.name}
                <span className="block text-xs text-muted-foreground">
                  {categories.find((c) => c.id === item.quadrant)?.name ?? item.quadrant} ·{" "}
                  {item.ring}
                </span>
              </span>
            </label>
          ))}
        </div>
        {matches.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {tx("No technologies match these filters.")}
          </p>
        )}
      </section>
    </ReportOptions>
  );
}
