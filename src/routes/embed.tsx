import { apiHead } from "@/lib/public-api";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { dict } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { RINGS, type RingId } from "@/lib/radar-types";
import { useBlips } from "@/lib/radar-geometry";
import { RadarChart } from "@/components/RadarChart";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/embed")({
  staticData: { sitemap: false },
  head: () =>
    apiHead("Embedded Radar — E20E Tools", "Interactive live technology radar for embedding."),
  beforeLoad: () => guardFeatureRoute("embed"),
  validateSearch: (raw: Record<string, unknown>) => ({
    theme: raw["theme"] === "dark" ? "dark" : "light",
    size: Math.max(240, Math.min(1600, Number(raw["size"]) || 600)),
    rings: String(raw["rings"] || "")
      .split(",")
      .filter((r): r is RingId => RINGS.includes(r as RingId)),
    quadrants: String(raw["quadrants"] || raw["sections"] || "")
      .split(",")
      .filter(Boolean),
  }),
  component: Embed,
});
function Embed() {
  const options = Route.useSearch();
  const { items, categories } = useRadarStore();
  const [rings, setRings] = useState<RingId[]>(options.rings);
  const filtered = items.filter(
    (i) =>
      (!rings.length || rings.includes(i.ring)) &&
      (!options.quadrants.length || options.quadrants.includes(i.quadrant)),
  );
  const blips = useBlips(filtered);
  // English-only; any ?lang= value is ignored. The site theme provider writes <html> after child effects run; keep the embed's forced look applied.
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      if (root.classList.contains("dark") !== (options.theme === "dark"))
        root.classList.toggle("dark", options.theme === "dark");
      if (root.dir !== "ltr") root.dir = "ltr";
      if (root.lang !== "en") root.lang = "en";
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { attributes: true, attributeFilter: ["class", "dir", "lang"] });
    return () => observer.disconnect();
  }, [options.theme]);
  return (
    <>
      <div
        className={`${options.theme} bg-background text-foreground p-3`}
        lang="en"
        dir="ltr"
        style={{ maxWidth: options.size, margin: "auto", colorScheme: options.theme }}
      >
        <div className="flex flex-wrap gap-2">
          {RINGS.map((r) => (
            <Button
              key={r}
              size="sm"
              variant="outline"
              aria-pressed={rings.includes(r)}
              onClick={() =>
                setRings((current) =>
                  current.includes(r) ? current.filter((v) => v !== r) : [...current, r],
                )
              }
            >
              {dict.en[`ring.${r}`]}
            </Button>
          ))}
        </div>
        <RadarChart
          blips={blips}
          categories={categories}
          onSelect={(item) =>
            window.open(`/tech/${encodeURIComponent(item.id)}`, "_blank", "noopener,noreferrer")
          }
        />
        <a href="/" target="_blank" rel="noopener noreferrer" className="text-xs underline">
          E20E · {"Technology Radar"}
        </a>
      </div>
    </>
  );
}
