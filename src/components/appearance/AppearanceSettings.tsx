import { useEffect, useLayoutEffect, useState } from "react";
import { ALL_THEME_FONTS, loadFonts } from "@/lib/theme-fonts";
import { PageLayoutPicker } from "./PageLayoutPicker";
import { SETTINGS_ANCHOR_EVENT } from "@/lib/settings-anchor";
import { useI18n } from "@/lib/i18n";
import {
  Globe,
  Heart,
  Info,
  Palette,
  PanelRight,
  Radar,
  RotateCcw,
  Stamp,
  Type,
  Moon,
  Sun,
  Monitor,
  LayoutTemplate,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useAuth } from "@/lib/auth";
import { isDefaultSiteStyle, withDefaultSiteStyle } from "@/lib/site-look";
import { useSiteLook } from "./use-site-look";
import {
  AboutRows,
  BrandPreview,
  FooterRows,
  LogoRow,
  SiteNameRows,
  ColourPalettePicker,
  FontPicker,
  SiteDetailStyle,
  SiteRadarStyle,
} from "./site-parts";
import { SettingsCard } from "@/components/manage/settings-ui";
import { RestoredThemeGallery, SettingsStyleGallery } from "./RestoredThemeGallery";
import { LoginStyleGallery } from "./LoginStyleGallery";

function ScopeBadge({ scope: _scope }: { scope: "everyone" }) {
  const { tx } = useI18n();
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary-ink">
      <Globe className="size-3" aria-hidden="true" /> {tx("Everyone")}
    </span>
  );
}

export function AppearanceSettings() {
  const { isAdmin } = useAuth();
  return isAdmin ? <AdminLook /> : null;
}

function AdminLook() {
  const { tx, tl } = useI18n();
  const [open, setOpen] = useState<Set<string>>(() => new Set(["look-themes"]));
  // The other pages load only the active theme's fonts; previews here need all of them.
  useEffect(() => loadFonts(ALL_THEME_FONTS), []);
  useLayoutEffect(() => {
    const onAnchor = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === "string" && id.startsWith("look-")) setOpen((s) => new Set(s).add(id));
    };
    window.addEventListener(SETTINGS_ANCHOR_EVENT, onAnchor);
    return () => window.removeEventListener(SETTINGS_ANCHOR_EVENT, onAnchor);
  }, []);
  const toggle = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const site = useSiteLook();
  const { confirm, confirmationDialog } = useConfirmDialog();
  return (
    <div className="space-y-5">
      {confirmationDialog}
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isDefaultSiteStyle(site.draft)}
          onClick={async () => {
            if (
              await confirm(
                tx(
                  "Reset the site colours, font, radar, details, markers and page layouts (technology page, GovCom, requests and reports) for everyone? Branding stays unchanged. Nothing changes until Save.",
                ),
                { title: tx("Reset site style"), confirmLabel: tx("Reset"), reversible: true },
              )
            )
              site.replace(withDefaultSiteStyle(site.draft));
          }}
        >
          <RotateCcw className="size-4" /> {tx("Reset site style")}
        </Button>
      </div>
      {site.error && (
        <p role="alert" className="text-sm text-destructive">
          {site.error}
        </p>
      )}
      <nav
        aria-label={tx("Appearance categories")}
        className="flex flex-wrap gap-2 border-b border-border pb-4"
      >
        {[
          { id: "look-themes", label: tx("Themes"), icon: Palette },
          { id: "look-settings-style", label: tx("Settings styles"), icon: Monitor },
          { id: "look-login", label: tx("Sign-in screen"), icon: Monitor },
          { id: "look-colours", label: tx("Colours"), icon: Palette },
          { id: "look-fonts", label: tx("Fonts"), icon: Type },
          { id: "look-mode", label: tx("Display mode"), icon: Moon },
          { id: "look-radar", label: tx("Radar"), icon: Radar },
          { id: "look-details", label: tx("Technology details"), icon: PanelRight },
          { id: "look-pages", label: tx("Page layouts"), icon: LayoutTemplate },
        ].map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setOpen((s) => new Set(s).add(id));
              requestAnimationFrame(() =>
                document.getElementById(id)?.scrollIntoView({ block: "start" }),
              );
            }}
          >
            <Icon className="size-4" aria-hidden="true" /> {tl(label)}
          </Button>
        ))}
      </nav>
      <SettingsCard
        id="look-themes"
        collapsed={!open.has("look-themes")}
        onToggle={() => toggle("look-themes")}
        icon={Palette}
        title={tx("Themes · 17")}
        layout="stack"
      >
        <RestoredThemeGallery site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-settings-style"
        collapsed={!open.has("look-settings-style")}
        onToggle={() => toggle("look-settings-style")}
        icon={Monitor}
        title={tx("Settings styles · 6")}
        layout="stack"
      >
        <SettingsStyleGallery site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-colours"
        collapsed={!open.has("look-colours")}
        onToggle={() => toggle("look-colours")}
        icon={Palette}
        title={
          <>
            {tx("Colours")} <ScopeBadge scope="everyone" />
          </>
        }
      >
        <ColourPalettePicker site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-login"
        collapsed={!open.has("look-login")}
        onToggle={() => toggle("look-login")}
        icon={Monitor}
        title={
          <>
            {tx("Sign-in screen")} <ScopeBadge scope="everyone" />
          </>
        }
        layout="stack"
      >
        <LoginStyleGallery site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-fonts"
        collapsed={!open.has("look-fonts")}
        onToggle={() => toggle("look-fonts")}
        icon={Type}
        title={
          <>
            {tx("Fonts")} <ScopeBadge scope="everyone" />
          </>
        }
        layout="stack"
      >
        <FontPicker site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-mode"
        collapsed={!open.has("look-mode")}
        onToggle={() => toggle("look-mode")}
        icon={Moon}
        title={
          <>
            {tx("Display mode")} <ScopeBadge scope="everyone" />
          </>
        }
        layout="stack"
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label={tx("Display mode")}>
          {(
            [
              { id: "auto", label: tx("Theme default"), icon: Monitor },
              { id: "light", label: tx("Light mode"), icon: Sun },
              { id: "dark", label: tx("Night mode"), icon: Moon },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              variant={site.draft.siteMode === id ? "default" : "outline"}
              aria-pressed={site.draft.siteMode === id}
              onClick={() => site.set("siteMode", id)}
            >
              <Icon className="size-4" aria-hidden="true" /> {tl(label)}
            </Button>
          ))}
        </div>
      </SettingsCard>
      <SettingsCard
        id="look-radar"
        collapsed={!open.has("look-radar")}
        onToggle={() => toggle("look-radar")}
        icon={Radar}
        title={
          <>
            {tx("Radar")} <ScopeBadge scope="everyone" />
          </>
        }
      >
        <SiteRadarStyle site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-details"
        collapsed={!open.has("look-details")}
        onToggle={() => toggle("look-details")}
        icon={PanelRight}
        title={
          <>
            {tx("Technology details panel")} <ScopeBadge scope="everyone" />
          </>
        }
      >
        <SiteDetailStyle site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-pages"
        collapsed={!open.has("look-pages")}
        onToggle={() => toggle("look-pages")}
        icon={LayoutTemplate}
        title={
          <>
            {tx("Page layouts")} <ScopeBadge scope="everyone" />
          </>
        }
      >
        <PageLayoutPicker site={site} />
      </SettingsCard>
    </div>
  );
}

/** Settings → General & branding → Branding & About (admins; site-wide draft, shell Save). */
export function BrandingSettings() {
  const { isAdmin } = useAuth();
  return isAdmin ? <AdminBranding /> : null;
}

function AdminBranding() {
  const { tx } = useI18n();
  const site = useSiteLook();
  return (
    <div className="space-y-5">
      {site.error && (
        <p role="alert" className="text-sm text-destructive">
          {site.error}
        </p>
      )}
      <SettingsCard
        id="look-brand"
        icon={Stamp}
        title={
          <>
            {tx("Logo & site name")} <ScopeBadge scope="everyone" />
          </>
        }
        description={tx("Shown in the header, the sign-in screen and reports.")}
      >
        <LogoRow site={site} />
        <SiteNameRows site={site} />
      </SettingsCard>
      <SettingsCard
        id="look-footer"
        icon={Heart}
        title={
          <>
            {tx("Footer credit")} <ScopeBadge scope="everyone" />
          </>
        }
        description={tx("The credit line at the bottom of every page.")}
      >
        <FooterRows site={site} />
        <div className="pt-3">
          <BrandPreview site={site} />
        </div>
      </SettingsCard>
      <SettingsCard
        id="look-about"
        icon={Info}
        title={
          <>
            {tx("About this application")} <ScopeBadge scope="everyone" />
          </>
        }
        description={tx("What Help → About shows.")}
      >
        <AboutRows site={site} />
      </SettingsCard>
    </div>
  );
}
