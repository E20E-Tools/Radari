import { Check, ExternalLink } from "lucide-react";
import { useRadarStore } from "@/lib/radar-store";
import {
  GOVCOM_LAYOUT_INFO,
  TECH_PAGE_LAYOUT_INFO,
  type GovcomLayout,
  type TechPageLayout,
} from "@/lib/page-layouts";
import type { SiteLookApi } from "./use-site-look";

const dark = "bg-[oklch(0.25_0.04_160)]";
const box = "rounded-sm border border-border bg-card";
const bar = "rounded-sm bg-muted-foreground/30";

/** Tiny decorative previews (tokens only). */
function TechMock({ id }: { id: TechPageLayout }) {
  return (
    <div className="h-24 overflow-hidden bg-muted/40 p-2" aria-hidden="true">
      {id === "classic" && (
        <div className={`grid h-full grid-cols-[2fr_1fr] gap-1 p-1 ${box}`}>
          <div className="space-y-1">
            <div className="h-3 w-3/4 rounded-sm bg-foreground/60" />
            <div className={`h-2 ${bar}`} />
            <div className="h-6 rounded-sm bg-primary/15" />
          </div>
          <div className={`${box}`} />
        </div>
      )}
      {id === "brief" && (
        <div className="flex h-full flex-col gap-1">
          <div className={`h-9 rounded-sm ${dark}`} />
          <div className="-mt-3 grid grid-cols-4 gap-1 px-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-5 ${box}`} />
            ))}
          </div>
          <div className="grid flex-1 grid-cols-[1fr_3fr] gap-1">
            <div className={bar} />
            <div className={box} />
          </div>
        </div>
      )}
      {id === "dossier" && (
        <div className="grid h-full grid-cols-[2fr_1fr] gap-1.5">
          <div className="space-y-1">
            <div className="h-4 w-4/5 rounded-sm bg-foreground/70" />
            <div className="grid grid-cols-2 overflow-hidden rounded-sm">
              <div className="h-6 bg-success/60" />
              <div className="h-6 bg-destructive/30" />
            </div>
            <div className="h-0.5 bg-foreground/70" />
            <div className={`h-2 ${bar}`} />
          </div>
          <div className={`rounded-sm ${dark}`} />
        </div>
      )}
      {id === "board" && (
        <div className="grid h-full grid-cols-4 grid-rows-2 gap-1">
          <div className={`col-span-2 row-span-2 rounded-sm ${dark}`} />
          <div className={box} />
          <div className={`${box} bg-warning/20`} />
          <div className={`col-span-2 ${box} bg-success/20`} />
        </div>
      )}
    </div>
  );
}

function GovMock({ id }: { id: GovcomLayout }) {
  return (
    <div className="h-24 overflow-hidden bg-muted/40 p-2" aria-hidden="true">
      {id === "classic" && (
        <div className="flex h-full flex-col gap-1">
          <div className="flex gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className={`h-2 flex-1 ${bar}`} />
            ))}
          </div>
          <div className="grid grid-cols-6 gap-0.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={`h-4 ${box}`} />
            ))}
          </div>
          <div className={`flex-1 ${box}`} />
        </div>
      )}
      {id === "mission" && (
        <div className="grid h-full grid-cols-[1fr_4fr] gap-1">
          <div className={`rounded-sm ${dark}`} />
          <div className="flex flex-col gap-1">
            <div className={`h-6 rounded-sm ${dark}`} />
            <div className="grid flex-1 grid-cols-6 gap-0.5">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className={`${box} ${i === 0 ? "bg-success/25" : ""}`} />
              ))}
            </div>
          </div>
        </div>
      )}
      {id === "boardroom" && (
        <div className="grid h-full grid-cols-[2fr_1fr] gap-1">
          <div className={`flex flex-col gap-1 p-1 ${box}`}>
            <div className="h-2.5 w-1/2 rounded-sm bg-foreground/60" />
            <div className={`h-4 ${box}`} />
            <div className={`h-4 ${box}`} />
          </div>
          <div className={`rounded-sm ${dark}`} />
        </div>
      )}
    </div>
  );
}

function Cards<T extends string>({
  legend,
  info,
  value,
  onChange,
  Mock,
  previewHref,
}: {
  legend: string;
  info: { id: T; name: string; description: string }[];
  value: T;
  onChange: (v: T) => void;
  Mock: (p: { id: T }) => React.ReactElement;
  /** Page that shows this layout via `?layout=`; null when there is nothing to open. */
  previewHref: (id: T) => string | null;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-foreground">{legend}</legend>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {info.map((l) => {
          const on = l.id === value;
          const href = previewHref(l.id);
          return (
            <div key={l.id} className="space-y-1.5">
              <label
                className={`relative block cursor-pointer overflow-hidden rounded-xl border bg-card text-start transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring ${
                  on
                    ? "border-primary ring-1 ring-primary"
                    : "border-border hover:border-primary/60"
                }`}
              >
                <input
                  type="radio"
                  name={legend}
                  value={l.id}
                  checked={on}
                  onChange={() => onChange(l.id)}
                  className="sr-only"
                />
                <Mock id={l.id} />
                <span className="block p-3">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-card-foreground">
                    {on && <Check className="size-4 text-primary" aria-hidden="true" />}
                    {l.name}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">{l.description}</span>
                </span>
              </label>
              {href && (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1 px-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  Preview {l.name}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Settings › Appearance › Page layouts: technology page and GovCom (site-wide, saved with Save). */
export function PageLayoutPicker({ site }: { site: SiteLookApi }) {
  const firstItem = useRadarStore().items[0]?.id;
  return (
    <div className="space-y-6">
      <Cards
        legend="Technology page"
        info={TECH_PAGE_LAYOUT_INFO}
        value={site.draft.techPageLayout}
        onChange={(v) => site.set("techPageLayout", v)}
        Mock={TechMock}
        previewHref={(id) =>
          firstItem ? `/tech/${encodeURIComponent(firstItem)}?layout=${id}` : null
        }
      />
      <Cards
        legend="GovCom"
        info={GOVCOM_LAYOUT_INFO}
        value={site.draft.govcomLayout}
        onChange={(v) => site.set("govcomLayout", v)}
        Mock={GovMock}
        previewHref={(id) => `/manage/committee?layout=${id}`}
      />
      <p className="text-xs text-muted-foreground">
        Layouts change only how pages are arranged. Content, actions and permissions stay the same.
        The quick details panel has its own styles in Technology details panel. Preview opens the
        page with that layout in a new tab without saving anything.
      </p>
    </div>
  );
}
