import { useI18n } from "@/lib/i18n";
import { Check } from "lucide-react";
import { DETAIL_STYLES, type DetailStyleId } from "@/lib/detail-style";

/** Tiny decorative mock of each layout (tokens only). */
function Mock({ id }: { id: DetailStyleId }) {
  const bar = "rounded-sm bg-muted-foreground/30";
  const box = "rounded-sm border border-border bg-card";
  return (
    <div className="relative h-24 overflow-hidden bg-muted/40 p-2" aria-hidden="true">
      {id === "classic" && (
        <div className={`mx-auto h-full w-3/4 ${box}`}>
          <div className="h-5 rounded-t-sm bg-ring-adopt/40" />
          <div className="grid grid-cols-2 gap-1 p-1.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-2.5 ${bar}`} />
            ))}
          </div>
        </div>
      )}
      {id === "drawer" && (
        <div className={`absolute inset-y-1 end-1 w-1/2 ${box} border-s-4 border-s-ring-trial`}>
          <div className="m-1.5 flex gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-2 flex-1 ${bar}`} />
            ))}
          </div>
          <div className={`mx-1.5 h-8 ${bar}`} />
        </div>
      )}
      {id === "mission" && (
        <div className="dark flex h-full gap-1.5 rounded-sm border border-primary/50 bg-background p-1.5">
          <div className="size-14 shrink-0 rounded-full border-4 border-ring-assess" />
          <div className="grid flex-1 grid-cols-2 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-sm border border-primary/40" />
            ))}
          </div>
        </div>
      )}
      {id === "glass" && (
        <div className="mx-auto h-full w-3/4 overflow-hidden rounded-md border border-border/60 bg-card/60">
          <div className="h-9 bg-gradient-to-br from-ring-hold/60 to-ring-hold/10" />
          <div className={`m-1.5 h-2 ${bar}`} />
          <div className={`mx-1.5 h-2 ${bar}`} />
        </div>
      )}
      {id === "brief" && (
        <div className={`absolute inset-y-1 end-1 w-1/2 overflow-hidden ${box}`}>
          <div className="h-8 bg-[oklch(0.25_0.04_160)]" />
          <div className="-mt-3 grid grid-cols-2 gap-1 px-1.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-4 ${box}`} />
            ))}
          </div>
        </div>
      )}
      {id === "dossier" && (
        <div className={`absolute inset-y-1 end-1 w-1/2 p-1.5 ${box}`}>
          <div className="h-3 w-4/5 rounded-sm bg-foreground/70" />
          <div className="mt-1.5 grid grid-cols-2 overflow-hidden rounded-sm">
            <div className="h-5 bg-success/60" />
            <div className="h-5 bg-destructive/30" />
          </div>
          <div className="mt-1.5 grid grid-cols-4 gap-0.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className={`h-1 rounded-full ${i < 2 ? "bg-success" : "bg-warning/50"}`}
              />
            ))}
          </div>
        </div>
      )}
      {id === "board" && (
        <div className="grid h-full grid-cols-3 grid-rows-2 gap-1">
          <div className="row-span-2 rounded-sm bg-[oklch(0.25_0.04_160)]" />
          <div className={box} />
          <div className={`${box} bg-warning/20`} />
          <div className={box} />
          <div className={`${box} bg-success/20`} />
        </div>
      )}
      {id === "bento" && (
        <div className="grid h-full grid-cols-4 grid-rows-2 gap-1">
          <div className={`col-span-3 ${box}`} />
          <div className={`row-span-2 ${box}`} />
          <div className={`col-span-2 ${box}`} />
          <div className={box} />
        </div>
      )}
    </div>
  );
}

/** Cards for the eight details layouts plus an optional "Use site default" card. */
export function DetailStylePicker({
  value,
  onChange,
  allowSite,
  siteDefault,
  label,
}: {
  value: DetailStyleId | "site";
  onChange: (v: DetailStyleId | "site") => void;
  allowSite?: boolean;
  siteDefault?: DetailStyleId;
  label: string;
}) {
  const { tl, tx } = useI18n();
  const card = (selected: boolean) =>
    `relative flex min-h-11 flex-col overflow-hidden rounded-lg border text-start transition-colors ${selected ? "border-primary ring-2 ring-primary/40" : "border-border hover:border-primary/60"}`;
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {allowSite && (
        <button
          type="button"
          role="radio"
          aria-checked={value === "site"}
          onClick={() => onChange("site")}
          className={card(value === "site")}
        >
          <div className="flex h-24 items-center justify-center bg-muted/40 px-2 text-center text-xs text-muted-foreground">
            {siteDefault
              ? tx("Site default: {name}", {
                  name: DETAIL_STYLES.find((s) => s.id === siteDefault)?.name ?? "",
                })
              : tx("Site default")}
          </div>
          <div className="bg-card p-2 text-sm font-semibold text-foreground">
            {tx("Use site default")}
          </div>
          {value === "site" && <Check className="absolute end-2 top-2 size-4 text-primary" />}
        </button>
      )}
      {DETAIL_STYLES.map((s) => (
        <button
          key={s.id}
          type="button"
          role="radio"
          aria-checked={value === s.id}
          onClick={() => onChange(s.id)}
          className={card(value === s.id)}
        >
          <Mock id={s.id} />
          <div className="bg-card p-2">
            <div className="text-sm font-semibold text-foreground">{s.name}</div>
            <div className="text-xs text-muted-foreground">{tl(s.description)}</div>
          </div>
          {value === s.id && <Check className="absolute end-2 top-2 size-4 text-primary" />}
        </button>
      ))}
    </div>
  );
}
