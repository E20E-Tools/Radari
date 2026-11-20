import { useRef, useState } from "react";
import { Check, Heart, ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { RadarChart } from "@/components/RadarChart";
import { RadarStylePicker } from "@/components/radar/RadarStylePicker";
import { DetailStylePicker } from "@/components/item-detail/DetailStylePicker";
import { AboutAppDialog } from "@/components/AboutAppDialog";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { useBlips } from "@/lib/radar-geometry";
import { FOOTER_DEFAULTS } from "@/lib/footer-links";
import { ABOUT_LIMITS, withAbout } from "@/lib/about-app";
import { INDICATOR_GROUPS, type IndicatorGroup } from "@/lib/radar-indicators";
import { COLOR_THEMES, FONT_THEMES, SITE_TEXT_MAX, SITE_URL_MAX } from "@/lib/site-look";
import type { SiteLookApi } from "./use-site-look";
import { SettingRow, settingsInput } from "@/components/manage/settings-ui";

/** Site-wide look controls (admin; stored for everyone). Drafts come from useSiteLook. */

const choice = (selected: boolean) =>
  `relative flex flex-col rounded-lg border p-3 text-start transition-colors focus-visible:outline-2 ${
    selected ? "border-primary ring-2 ring-primary/40" : "border-border hover:border-primary/60"
  }`;

function SavedTag({ show }: { show: boolean }) {
  const { tx } = useI18n();
  return show ? <span className="text-[11px] text-muted-foreground">{tx("Saved")}</span> : null;
}

export function ColourPalettePicker({ site }: { site: SiteLookApi }) {
  const { tl, tx } = useI18n();
  return (
    <div
      role="radiogroup"
      aria-label={tx("Site colour palette")}
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
    >
      {COLOR_THEMES.map((t) => {
        const selected = site.draft.colorTheme === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => site.set("colorTheme", t.id)}
            className={choice(selected)}
          >
            <span
              data-color-theme={t.id}
              className="theme-preview flex h-9 overflow-hidden rounded border border-border"
              aria-hidden="true"
            >
              <span className="flex-1 bg-background" />
              <span className="flex-1 bg-card" />
              <span className="flex-1 bg-primary" />
              <span className="flex-1 bg-accent" />
              <span className="flex-1 bg-ring-adopt" />
              <span className="flex-1 bg-ring-hold" />
            </span>
            <span className="mt-2 flex items-center justify-between gap-2">
              <span dir="ltr" className="text-sm font-semibold text-foreground">
                {t.name}
              </span>
              <SavedTag show={site.saved.colorTheme === t.id} />
            </span>
            <span className="mt-0.5 text-xs text-muted-foreground">{tl(t.description)}</span>
            {selected && <Check className="absolute end-2 top-2 size-4 text-primary" />}
          </button>
        );
      })}
    </div>
  );
}

export function FontPicker({ site }: { site: SiteLookApi }) {
  const { tl, tx } = useI18n();
  return (
    <div
      role="radiogroup"
      aria-label={tx("Site font")}
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
    >
      {FONT_THEMES.map((f) => {
        const selected = site.draft.fontTheme === f.id;
        return (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => site.set("fontTheme", f.id)}
            className={choice(selected)}
          >
            <span
              data-font-theme={f.id}
              className="block rounded border border-border bg-background p-2.5"
              aria-hidden="true"
            >
              <span
                className="block text-base font-semibold text-foreground"
                style={{ fontFamily: f.sample }}
              >
                {tx("Technology Radar")}
              </span>
              <span className="block text-xs text-muted-foreground">
                {tx("Adopt · Trial · Assess · Hold")}
              </span>
            </span>
            <span className="mt-2 flex items-center justify-between gap-2">
              <span dir="ltr" className="text-sm font-semibold text-foreground">
                {f.name}
              </span>
              <SavedTag show={site.saved.fontTheme === f.id} />
            </span>
            <span className="mt-0.5 text-xs text-muted-foreground">{tl(f.description)}</span>
            {selected && <Check className="absolute end-2 top-2 size-4 text-primary" />}
          </button>
        );
      })}
    </div>
  );
}

const GROUP_TEXT: Record<IndicatorGroup, [string, string]> = {
  change: ["Change status", "New, moved in and moved out markers"],
  review: ["Review dates", "Overdue and due-within-30-days dots"],
  security: ["Security status", "Shield for not approved or pending review"],
  licence: ["Licence attention", "Diamond for licences that need review"],
};

/** Site default radar style with a live preview, and the indicator groups shown by default. */
export function SiteRadarStyle({ site }: { site: SiteLookApi }) {
  const { tl, tx } = useI18n();
  const { items } = useRadarStore();
  const blips = useBlips(items);
  return (
    <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <RadarStylePicker
          label={tx("Default radar style")}
          value={site.draft.radarStyle}
          onChange={(v) => v !== "site" && site.set("radarStyle", v)}
        />
        <figure className="min-w-0">
          <figcaption className="mb-2 text-xs font-medium text-muted-foreground">
            {tx("Live preview")}
          </figcaption>
          <div className="pointer-events-none rounded-lg border border-border bg-background p-2">
            <RadarChart
              blips={blips}
              onSelect={() => {}}
              highlightId={null}
              styleId={site.draft.radarStyle}
            />
          </div>
        </figure>
      </div>
      <div>
        <h5 className="mb-2 text-sm font-medium text-foreground">{tx("Markers on the radar")}</h5>
        <div className="grid gap-2 sm:grid-cols-2">
          {INDICATOR_GROUPS.map((g) => (
            <label
              key={g}
              className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border p-3"
            >
              <span className="text-sm">
                <span className="font-medium text-foreground">{tl(GROUP_TEXT[g][0])}</span>
                <span className="block text-xs text-muted-foreground">{tl(GROUP_TEXT[g][1])}</span>
              </span>
              <Switch
                checked={site.draft.indicators[g]}
                onCheckedChange={(v) =>
                  site.set("indicators", { ...site.draft.indicators, [g]: v })
                }
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SiteDetailStyle({ site }: { site: SiteLookApi }) {
  const { tx } = useI18n();
  return (
    <DetailStylePicker
      label={tx("Default details panel style")}
      value={site.draft.detailStyle}
      onChange={(v) => v !== "site" && site.set("detailStyle", v)}
    />
  );
}

type TextKey =
  "title" | "footerPrefix" | "footerFirst" | "footerSecond" | "footerFirstUrl" | "footerSecondUrl";

function TextField({
  site,
  k,
  label,
  hint,
  url,
}: {
  site: SiteLookApi;
  k: TextKey;
  label: string;
  hint?: string;
  url?: boolean;
}) {
  const id = `site-${k}`;
  return (
    <SettingRow label={label} hint={hint} htmlFor={id} wide>
      <input
        id={id}
        className={settingsInput}
        type={url ? "url" : "text"}
        inputMode={url ? "url" : undefined}
        placeholder={url ? "https://" : undefined}
        maxLength={url ? SITE_URL_MAX : SITE_TEXT_MAX}
        value={site.draft[k]}
        onChange={(e) => site.set(k, e.target.value)}
      />
    </SettingRow>
  );
}

/** Logo upload as one row. */
export function LogoRow({ site }: { site: SiteLookApi }) {
  const { tx } = useI18n();
  const d = site.draft;
  return (
    <SettingRow
      label={tx("Logo")}
      hint={tx(
        "PNG, JPEG or WebP up to 10 MB. It is resized to 640 px and hidden photo data is removed.",
      )}
      wide
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex size-16 items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-background">
          {d.logo ? (
            <img src={d.logo} alt="" className="size-full object-contain" />
          ) : (
            <ImagePlus className="size-6 text-muted-foreground" />
          )}
        </div>
        <label className="inline-flex min-h-10 cursor-pointer items-center rounded-md border border-border px-3 text-sm text-foreground hover:bg-accent">
          {site.uploading ? tx("Uploading…") : d.logo ? tx("Replace logo") : tx("Upload logo")}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={site.uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void site.upload(f);
            }}
          />
        </label>
        {d.logo && (
          <Button type="button" variant="ghost" size="sm" onClick={site.removeLogo}>
            <X /> {tx("Remove logo")}
          </Button>
        )}
      </div>
    </SettingRow>
  );
}

export function SiteNameRows({ site }: { site: SiteLookApi }) {
  const { tx } = useI18n();
  return (
    <>
      <TextField
        site={site}
        k="title"
        label={tx("Name (English)")}
        hint={tx("Header, sign-in screen and reports.")}
      />
    </>
  );
}

export function FooterRows({ site }: { site: SiteLookApi }) {
  const { tx } = useI18n();
  return (
    <>
      <TextField site={site} k="footerPrefix" label={tx("Text before the heart")} />
      <TextField site={site} k="footerFirst" label={tx("First attribution")} />
      <TextField
        site={site}
        k="footerFirstUrl"
        label={tx("First link")}
        hint={tx("Empty = no link.")}
        url
      />
      <TextField site={site} k="footerSecond" label={tx("Second attribution")} />
      <TextField
        site={site}
        k="footerSecondUrl"
        label={tx("Second link")}
        hint={tx("Empty = no link.")}
        url
      />
    </>
  );
}

/** Small live preview of header and footer. */
export function BrandPreview({ site }: { site: SiteLookApi }) {
  const { tx } = useI18n();
  const d = site.draft;
  const shownTitle = d.title;
  return (
    <figure
      className="flex flex-col rounded-xl border border-border bg-background p-4"
      aria-label={tx("Header and footer preview")}
    >
      <figcaption className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {tx("Preview")}
      </figcaption>
      <div className="mt-3 flex items-center gap-3 border-b border-border pb-3">
        {d.logo ? (
          <img src={d.logo} alt="" className="size-11 object-contain" />
        ) : (
          <div className="size-11 rounded-lg bg-muted" />
        )}
        <span className="min-w-0 break-words font-display text-xl font-semibold text-foreground">
          {shownTitle || "—"}
        </span>
      </div>
      <div className="flex items-center justify-center py-6 text-sm text-muted-foreground">
        {tx("Page content")}
      </div>
      <div
        dir="ltr"
        className="flex flex-wrap items-center justify-center gap-1.5 border-t border-border pt-3 text-sm text-muted-foreground"
      >
        <span>{d.footerPrefix || FOOTER_DEFAULTS.prefix}</span>
        <Heart className="size-4 fill-destructive text-destructive" aria-label="love" />
        <span className="break-words">
          {d.footerFirst} &amp; {d.footerSecond}
        </span>
      </div>
    </figure>
  );
}

/** Help → About content: version, developers and latest updates, as rows. */
export function AboutRows({ site }: { site: SiteLookApi }) {
  const { tx } = useI18n();
  const { settings } = useRadarStore();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const a = site.draft.about;
  const setAbout = (patch: Partial<typeof a>) => site.set("about", { ...a, ...patch });
  return (
    <>
      <SettingRow label={tx("Application version")} htmlFor="about-version" wide>
        <input
          id="about-version"
          className={settingsInput}
          maxLength={ABOUT_LIMITS.version}
          value={a.version}
          onChange={(e) => setAbout({ version: e.target.value })}
        />
      </SettingRow>
      <SettingRow label={tx("Developer information")} htmlFor="about-dev" wide>
        <textarea
          id="about-dev"
          className={settingsInput}
          rows={3}
          maxLength={ABOUT_LIMITS.developers}
          value={a.developers}
          onChange={(e) => setAbout({ developers: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        label={tx("Latest updates")}
        hint={tx("One per line.")}
        htmlFor="about-updates"
        wide
      >
        <textarea
          id="about-updates"
          className={settingsInput}
          rows={5}
          maxLength={ABOUT_LIMITS.updates}
          value={a.updates}
          onChange={(e) => setAbout({ updates: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        label={tx("Preview")}
        hint={tx("Uses the site name and logo above. All About information is public.")}
      >
        <Button
          ref={trigger}
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setOpen(true)}
        >
          {tx("Preview About")}
        </Button>
        <AboutAppDialog
          open={open}
          onOpenChange={setOpen}
          settings={withAbout({ ...settings, title: site.draft.title, logo: site.draft.logo }, a)}
          returnFocus={() => trigger.current?.focus()}
        />
      </SettingRow>
    </>
  );
}
