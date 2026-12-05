import { SiteBrandLogo } from "@/components/SiteBrandLogo";
import { type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";

/** Static sign-in frame; shared brand and attribution follow saved settings. */
export function CrtLoginFrame({ children, brand }: { children: ReactNode; brand?: ReactNode }) {
  const { tx } = useI18n();
  const { t } = useI18n();
  const { settings } = useRadarStore();
  const title = (settings.title || t("appName")).trim() || t("appName");

  return (
    <div className="crt-scope relative flex min-h-dvh flex-col overflow-hidden px-4 pb-6 pt-4 sm:px-6">
      <div className="crt-radar-bg" aria-hidden />
      <div className="crt-radar-scrim" aria-hidden />
      <div className="crt-entry-content relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center">
        {brand ?? (
          <div
            dir={"ltr"}
            className="crt-brand-lift mb-3 flex w-full flex-col items-center justify-center gap-0 text-center"
          >
            <SiteBrandLogo
              src={settings.logo}
              alt={title}
              className="h-auto w-[16rem] mb-4 max-w-full shrink-0 object-contain sm:mb-6 sm:w-[23rem]"
            />
            <span className="crt-entry-title font-brand max-w-full break-words text-4xl font-semibold leading-tight text-foreground sm:text-5xl">
              {title}
            </span>
            <span className="crt-entry-tagline mt-1.5 max-w-full break-words text-sm leading-snug text-muted-foreground sm:text-base">
              {tx("EA Tools built by EA, for EA")}
            </span>
          </div>
        )}

        <div className="crt-panel mx-auto w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}
