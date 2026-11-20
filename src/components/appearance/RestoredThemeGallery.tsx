import { useI18n } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { Eye, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { Confirm } from "@/components/gov/ui";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SceneCanvas } from "@/components/design/SceneCanvas";
import { SignatureThemeCard } from "@/components/design/SignatureThemeCard";
import {
  DESIGN_THEMES,
  previewDesignPrefs,
  useDesignPrefs,
  type DesignThemeId,
} from "@/lib/design-theme";
import { SETTINGS_STYLES, previewSettingsStyle } from "@/lib/settings-style";
import type { SiteLookApi } from "./use-site-look";
import { savedSiteMode } from "@/lib/unified-appearance";
import { useTheme } from "@/lib/theme";

/** A reversible local preview, never a browser preference or a settings write. */
export function RestoredThemeGallery({ site }: { site: SiteLookApi }) {
  const { tl, tx } = useI18n();
  const mode = useTheme();
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const prefs = useDesignPrefs();
  const baseline = useRef(prefs);
  const [selected, setSelected] = useState<DesignThemeId | null>(null);
  const latestSaved = useRef(site.saved);
  latestSaved.current = site.saved;
  useEffect(() => {
    const originalPrefs = baseline.current;
    return () => {
      previewDesignPrefs({ ...originalPrefs, theme: latestSaved.current.designTheme });
      modeRef.current.setDefault(
        savedSiteMode(
          latestSaved.current.colorTheme,
          latestSaved.current.designTheme,
          latestSaved.current.siteMode,
        ),
      );
    };
  }, []);
  useEffect(() => {
    setSelected(null);
    previewDesignPrefs({ ...baseline.current, theme: site.draft.designTheme });
    modeRef.current.set(
      savedSiteMode(site.draft.colorTheme, site.draft.designTheme, site.draft.siteMode),
      false,
    );
  }, [site.draft.designTheme, site.draft.colorTheme, site.draft.siteMode]);
  const preview = (theme: DesignThemeId | null) => {
    setSelected(theme);
    previewDesignPrefs({ ...baseline.current, theme: theme ?? site.draft.designTheme });
    modeRef.current.set(
      savedSiteMode(site.draft.colorTheme, theme ?? site.draft.designTheme, site.draft.siteMode),
      false,
    );
  };
  const hidden = site.draft.hiddenDesignThemes;
  const visible = DESIGN_THEMES.filter((t) => !hidden.includes(t.id));
  const removed = DESIGN_THEMES.filter((t) => hidden.includes(t.id));
  const remove = (id: DesignThemeId) => {
    if (selected === id) preview(null);
    site.set("hiddenDesignThemes", [...hidden, id]);
  };
  const restore = (id: DesignThemeId) =>
    site.set(
      "hiddenDesignThemes",
      hidden.filter((h) => h !== id),
    );
  /** Classic (the fallback) and the theme the site uses now cannot be removed. */
  const removable = (id: DesignThemeId) => id !== "classic" && id !== site.draft.designTheme;
  const tile = (id: DesignThemeId, name: string, card: ReactNode) => (
    <div key={id} className="relative">
      {card}
      {removable(id) && (
        <Confirm
          title={tx("Remove {name}?", { name })}
          body={tx(
            "It disappears from this gallery for every admin after you save. You can restore it from Removed themes.",
          )}
          confirmLabel={tx("Remove theme")}
          onConfirm={() => remove(id)}
          trigger={(open) => (
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={tx("Remove {name}", { name })}
              title={tx("Remove theme")}
              onClick={open}
              className="absolute end-2 top-2 z-10 size-9 bg-background/90 text-destructive shadow-sm hover:bg-background"
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        />
      )}
    </div>
  );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" role="status">
          {selected ? tx("Preview") : tx("Site design")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={!selected || selected === site.draft.designTheme}
            onClick={() => {
              if (!selected) return;
              site.set("designTheme", selected);
            }}
          >
            <Eye className="size-4" /> {tx("Use theme")}
          </Button>
          <Button variant="outline" size="sm" disabled={!selected} onClick={() => preview(null)}>
            <RotateCcw className="size-4" /> {tx("End preview")}
          </Button>
        </div>
      </div>
      <section aria-labelledby="signature-gallery-heading">
        <h4 id="signature-gallery-heading" className="mb-3 font-semibold">
          {tx("Signature — Radar experiences")}
        </h4>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible
            .filter((theme) => theme.signature)
            .map((meta) =>
              tile(
                meta.id,
                meta.name,
                <SignatureThemeCard
                  meta={meta}
                  selected={(selected ?? site.draft.designTheme) === meta.id}
                  dark
                  animate={false}
                  factor={0.6}
                  onPick={() => preview(meta.id)}
                />,
              ),
            )}
        </div>
      </section>
      <section aria-labelledby="ambient-gallery-heading">
        <h4 id="ambient-gallery-heading" className="mb-3 font-semibold">
          {tx("Classic & ambient")}
        </h4>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible
            .filter((theme) => !theme.signature)
            .map((meta) =>
              tile(
                meta.id,
                meta.name,
                <Button
                  variant="outline"
                  aria-pressed={(selected ?? site.draft.designTheme) === meta.id}
                  onClick={() => preview(meta.id)}
                  className="h-auto min-w-0 flex-col items-stretch overflow-hidden p-0 text-start whitespace-normal"
                >
                  <div
                    className="dt-scope relative h-32 w-full overflow-hidden bg-background"
                    data-design-theme={meta.id}
                  >
                    <SceneCanvas
                      theme={meta.id}
                      dark
                      factor={0.6}
                      animate={false}
                      labels={false}
                      className="absolute inset-0 size-full"
                    />
                  </div>
                  <div className="space-y-1 p-3">
                    <span className="flex items-center gap-2 font-semibold">
                      <Eye className="size-4 shrink-0" />
                      {meta.name}
                    </span>
                    <p className="text-xs text-muted-foreground">{tl(meta.description)}</p>
                  </div>
                </Button>,
              ),
            )}
        </div>
      </section>
      {removed.length > 0 && (
        <section aria-labelledby="removed-themes-heading">
          <h4 id="removed-themes-heading" className="mb-1 font-semibold">
            {tx("Removed themes")}
          </h4>
          <p className="mb-3 text-sm text-muted-foreground">
            {tx("Hidden from the gallery. Restore one to offer it again.")}
          </p>
          <ul className="flex flex-wrap gap-2">
            {removed.map((meta) => (
              <li key={meta.id}>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  onClick={() => restore(meta.id)}
                >
                  <Undo2 className="size-4" />
                  {tx("Restore {name}", { name: meta.name })}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** All six Settings designs share the existing site draft and Save/Discard. */
export function SettingsStyleGallery({ site }: { site: SiteLookApi }) {
  const { tx } = useI18n();
  useEffect(() => {
    previewSettingsStyle(site.draft.settingsStyle);
    return () => previewSettingsStyle(null);
  }, [site.draft.settingsStyle]);
  return (
    <section aria-labelledby="settings-gallery-heading">
      <h4 id="settings-gallery-heading" className="mb-3 font-semibold">
        {tx("Settings styles")}
      </h4>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {SETTINGS_STYLES.map((style) => (
          <Button
            key={style.id}
            variant="outline"
            aria-label={style.name}
            aria-pressed={site.draft.settingsStyle === style.id}
            onClick={() => site.set("settingsStyle", style.id)}
            className="h-auto min-w-0 flex-col items-stretch gap-0 overflow-hidden p-0 text-start whitespace-normal aria-pressed:border-primary aria-pressed:ring-2 aria-pressed:ring-primary/40"
          >
            <div
              data-settings-style={style.id}
              role="img"
              aria-label={tx("{name} Settings preview", { name: style.name })}
              className="grid h-40 grid-cols-[28%_1fr] overflow-hidden"
            >
              <div className="space-y-3 bg-ss-sidebar px-3 py-4" aria-hidden="true">
                <div className="h-2 w-4/5 rounded bg-ss-sidebar-foreground/70" />
                <div className="h-5 rounded bg-ss-sidebar-active" />
                <div className="h-2 w-3/4 rounded bg-ss-sidebar-muted/60" />
                <div className="h-2 w-4/5 rounded bg-ss-sidebar-muted/60" />
                <div className="h-2 w-2/3 rounded bg-ss-sidebar-muted/60" />
              </div>
              <div className="min-w-0 space-y-3 p-3" aria-hidden="true">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-2 w-2/5 rounded bg-foreground/70" />
                  <div className="h-5 w-9 rounded bg-primary" />
                </div>
                <div className="space-y-3 rounded border border-border bg-card p-3 shadow-ss-card">
                  <div className="h-2 w-3/5 rounded bg-card-foreground/70" />
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-2 w-1/2 rounded bg-muted-foreground/50" />
                    <div className="h-3 w-6 rounded-full bg-primary" />
                  </div>
                  <div className="h-4 rounded border border-input bg-background" />
                </div>
              </div>
            </div>
            <span className="bg-card p-3 text-sm font-semibold text-card-foreground">
              {style.name}
            </span>
          </Button>
        ))}
      </div>
    </section>
  );
}
