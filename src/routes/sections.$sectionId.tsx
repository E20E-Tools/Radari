import { guardFeatureRoute } from "@/lib/feature-provider";
import { PageHeading } from "@/components/PageHeading";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { RadarChart } from "@/components/RadarChart";
import { useBlips } from "@/lib/radar-geometry";
import { ItemDetail } from "@/components/ItemDetail";
import { Button } from "@/components/ui/button";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { RINGS, type RadarItem } from "@/lib/radar-types";

export const Route = createFileRoute("/sections/$sectionId")({
  staticData: { sitemap: true },
  beforeLoad: () => guardFeatureRoute("sections"),
  head: ({ params }) => ({
    meta: [
      { title: `${params.sectionId} — Radar Section | Tech Radar` },
      {
        name: "description",
        content: "Explore this radar section's technologies, adoption rings and plotted locations.",
      },
      { property: "og:title", content: `${params.sectionId} — Radar Section | Tech Radar` },
      {
        property: "og:description",
        content:
          "Technologies grouped by Adopt, Trial, Assess and Hold with their radar locations.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SectionPage,
});

function SectionPage() {
  const { sectionId } = Route.useParams();
  const { items, categories } = useRadarStore();
  const label = useCategoryLabel();
  const { t, tx } = useI18n();
  const [selected, setSelected] = useState<RadarItem | null>(null);
  const blips = useBlips(items).filter((blip) => blip.item.quadrant === sectionId);
  const category = categories.find((entry) => entry.id === sectionId);
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <Button asChild variant="outline" size="sm">
        <Link to="/">
          <ArrowLeft className="" />
          {t("radar")}
        </Link>
      </Button>
      <header className="mt-6 border-b border-border pb-5">
        <PageHeading>{category ? label(sectionId) : tx("Section not found")}</PageHeading>
        {category && (
          <p className="mt-2 text-sm text-muted-foreground">{t("results", { n: blips.length })}</p>
        )}
      </header>
      {category && (
        <>
          <div className="mx-auto mt-6 max-w-4xl">
            <RadarChart
              blips={blips}
              onSelect={setSelected}
              highlightId={selected?.id ?? null}
              interactiveSections
              showLegend
            />
          </div>
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {RINGS.map((ring) => {
              const entries = blips.filter((blip) => blip.item.ring === ring);
              return (
                <section key={ring}>
                  <h2 className="border-b border-border pb-3 font-semibold text-foreground">
                    {t(`ring.${ring}` as never)}{" "}
                    <span className="text-sm text-muted-foreground">({entries.length})</span>
                  </h2>
                  {entries.length === 0 && (
                    <p className="py-4 text-sm text-muted-foreground">{tx("No technologies")}</p>
                  )}
                  <ul className="divide-y divide-border">
                    {entries.map(({ item, index }) => (
                      <li key={item.id} className="py-2">
                        <Button
                          variant="ghost"
                          className="h-auto w-full justify-start whitespace-normal py-3 text-start"
                          onClick={() => setSelected(item)}
                        >
                          <span className="shrink-0 text-muted-foreground">{index}.</span>
                          <span className="min-w-0 break-words">{item.name ?? ""}</span>
                        </Button>
                        <p className="px-3 pb-2 text-xs text-muted-foreground">
                          {label(item.quadrant)} · {t(`ring.${item.ring}` as never)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
      <ItemDetail item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
