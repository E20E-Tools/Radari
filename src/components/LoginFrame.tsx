import { SiteBrandLogo } from "@/components/SiteBrandLogo";
import { lazy, Suspense, type ReactNode } from "react";
import { CrtLoginFrame } from "./CrtLoginFrame";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { resolveLoginStyle, type LoginStyle } from "@/lib/login-style";
import type { RadarSettings } from "@/lib/radar-types";
import { useFeature } from "@/lib/feature-provider";

const LoginBackdrop = lazy(() => import("./LoginBackdrop"));

export function LoginFrame({
  children,
  brand,
  style: override,
  preview = false,
  previewSettings,
}: {
  children: ReactNode;
  /** False where the site header (which has its own language switch) is already visible. */
  brand?: ReactNode;
  style?: LoginStyle;
  preview?: boolean;
  previewSettings?: RadarSettings;
}) {
  const store = useRadarStore();
  const { tx } = useI18n();
  const sso = useFeature("sso");
  const settings = previewSettings ?? store.settings;
  const style = resolveLoginStyle(override ?? settings.loginStyle);
  // The existing public read owns readiness: never paint a default frame then swap it.
  if (!store.loaded && !preview)
    return <div className="login-pending min-h-dvh bg-background" aria-busy="true" />;
  if (style === "radar")
    return (
      <>
        <CrtLoginFrame brand={brand}>{children}</CrtLoginFrame>
      </>
    );
  const title = settings.title || "Tech Radar";
  const identity = brand ?? (
    <div className="login-brand">
      <SiteBrandLogo src={settings.logo} alt={title} className="login-logo" />
      <span className="login-title font-brand">{title}</span>
      <span className="login-tagline">{tx("EA Tools built by EA, for EA")}</span>
    </div>
  );
  return (
    <div className={`crt-scope login-frame login-${style}`} data-login-style={style} dir="ltr">
      <Suspense fallback={null}>
        <LoginBackdrop style={style} categories={store.categories} />
      </Suspense>
      <div className="login-brand-panel">
        {identity}
        {style === "split" && (
          <>
            <svg className="login-mini-radar" viewBox="0 0 240 240" aria-hidden="true">
              {[24, 48, 72, 96].map((r) => (
                <circle
                  key={r}
                  cx="120"
                  cy="120"
                  r={r}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.25"
                />
              ))}
              <path d="M24 120h192M120 24v192" stroke="currentColor" strokeOpacity="0.2" />
              <path
                className="login-mini-sweep"
                d="M120 120L120 24A96 96 0 0 1 188 52Z"
                fill="currentColor"
                fillOpacity="0.12"
              />
              <g fill="currentColor">
                <circle cx="153" cy="82" r="3" />
                <circle cx="64" cy="130" r="3" />
                <circle cx="164" cy="178" r="3" />
              </g>
            </svg>
            <ul className="login-value-points">
              {(["Explore technologies", "Track decisions", "Request changes"] as const).map(
                (text) => (
                  <li key={text}>{tx(text)}</li>
                ),
              )}
            </ul>
          </>
        )}
      </div>
      <div className="login-card-area">
        <div className="login-card">{children}</div>
        {style === "minimal" && settings.ssoEnabled && sso.allowed && (
          <p className="login-trust">{tx("Single sign-on supported")}</p>
        )}
      </div>
    </div>
  );
}
