import { apiHead } from "@/lib/public-api";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { dict } from "@/lib/i18n";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { RINGS, type RadarItem, type RingId } from "@/lib/radar-types";
import { useBlips } from "@/lib/radar-geometry";
import { embedComplete, embedItems, parseEmbedSearch, type EmbedOptions } from "@/lib/embed-views";
import { RadarChart } from "@/components/RadarChart";
import { Button } from "@/components/ui/button";
import { RingPill } from "@/components/analyze/AnalyzePage";

export const Route = createFileRoute("/embed")({
  staticData: { sitemap: false },
  head: () =>
    apiHead("Embedded Radar — E20E Tools", "Interactive live technology radar for embedding."),
  beforeLoad: () => guardFeatureRoute("embed"),
  // view=quadrant&quadrant=<id> · view=ring&ring=<ring> · view=tech&item=<id>; default: whole radar.
  validateSearch: (raw: Record<string, unknown>) => parseEmbedSearch(raw),
  component: Embed,
});

const ringLabel = (r: RingId) => dict.en[`ring.${r}`];
const openTech = (item: RadarItem) =>
  window.open(`/tech/${encodeURIComponent(item.id)}`, "_blank", "noopener,noreferrer");

function Embed() {
  const options = Route.useSearch();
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
    <div
      className={`${options.theme} bg-background text-foreground p-3`}
      lang="en"
      dir="ltr"
      style={{
        maxWidth: options.view === "tech" ? 480 : options.size,
        margin: "auto",
        colorScheme: options.theme,
      }}
    >
      {options.view === "radar" ? <RadarView options={options} /> : <FocusedView o={options} />}
      <a href="/" target="_blank" rel="noopener noreferrer" className="text-xs underline">
        E20E · {"Technology Radar"}
      </a>
    </div>
  );
}

function RadarView({ options }: { options: EmbedOptions }) {
  const { items, categories } = useRadarStore();
  const [rings, setRings] = useState<RingId[]>(options.rings);
  const filtered = embedItems(items, { ...options, rings });
  const blips = useBlips(filtered);
  return (
    <>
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
            {ringLabel(r)}
          </Button>
        ))}
      </div>
      <RadarChart blips={blips} categories={categories} onSelect={openTech} />
    </>
  );
}

/** One quadrant, one ring, or a single technology card. */
function FocusedView({ o }: { o: EmbedOptions }) {
  const { items, categories, loaded } = useRadarStore();
  const label = useCategoryLabel();
  const shown = embedItems(items, o);
  const blips = useBlips(o.view === "tech" ? [] : shown);
  const known =
    o.view === "quadrant" ? categories.some((c) => c.id === o.quadrant) : o.view !== "tech";
  if (!embedComplete(o) || (loaded && o.view === "tech" && !shown.length) || (loaded && !known))
    return (
      <p role="status" className="py-6 text-center text-sm text-muted-foreground">
        {o.view === "tech"
          ? "This technology is not on the public radar."
          : "This part of the radar is not available."}
      </p>
    );
  if (!loaded)
    return (
      <p role="status" className="py-6 text-center text-sm text-muted-foreground">
        {"Loading the radar…"}
      </p>
    );
  if (o.view === "tech") return <TechCard item={shown[0]!} quadrant={label(shown[0]!.quadrant)} />;
  const title = o.view === "quadrant" ? label(o.quadrant) : ringLabel(o.ring as RingId);
  const groups =
    o.view === "quadrant"
      ? RINGS.map((r) => ({ key: r, name: ringLabel(r), list: shown.filter((i) => i.ring === r) }))
      : categories.map((c) => ({
          key: c.id,
          name: label(c.id),
          list: shown.filter((i) => i.quadrant === c.id),
        }));
  return (
    <section aria-labelledby="embed-title" className="space-y-3">
      <h1 id="embed-title" className="font-display text-xl font-semibold">
        {title}
        <span className="ms-2 text-sm font-normal text-muted-foreground">
          {shown.length === 1 ? "1 technology" : `${shown.length} technologies`}
        </span>
      </h1>
      {shown.length > 0 && <RadarChart blips={blips} categories={categories} onSelect={openTech} />}
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{"No technologies here yet."}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {groups
            .filter((g) => g.list.length)
            .map((g) => (
              <div key={g.key}>
                <h2 className="mb-1 text-sm font-semibold">{g.name}</h2>
                <ul className="space-y-0.5 text-sm">
                  {[...g.list]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((i) => (
                      <li key={i.id}>
                        <a
                          href={`/tech/${encodeURIComponent(i.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline-offset-2 hover:underline"
                        >
                          {i.name}
                        </a>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

function TechCard({ item, quadrant }: { item: RadarItem; quadrant: string }) {
  const text = item.description.trim();
  return (
    <article
      aria-labelledby="embed-title"
      className="space-y-2 rounded-lg border border-border p-4"
    >
      <h1 id="embed-title" className="font-display text-lg font-semibold">
        {item.name}
      </h1>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <RingPill ring={item.ring} label={ringLabel(item.ring)} />
        <span className="text-muted-foreground">{quadrant}</span>
      </p>
      {text && (
        <p className="line-clamp-4 text-sm leading-relaxed text-muted-foreground">
          {text.length > 400 ? `${text.slice(0, 400)}…` : text}
        </p>
      )}
      <a
        href={`/tech/${encodeURIComponent(item.id)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-block text-sm font-medium text-primary underline"
      >
        {"Read more on the radar"}
      </a>
    </article>
  );
}
