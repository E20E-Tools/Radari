import { SiteBrandLogo } from "@/components/SiteBrandLogo";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { LogIn, UserRound } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { LoginFrame } from "@/components/LoginFrame";
import { Button } from "@/components/ui/button";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { HomeScreenLayout } from "@/components/home/HomeLayout";
import { useHomeBlockProps } from "@/components/home/home-layout-context";

import { canEnterHome, isGuestEntryEnabled } from "@/lib/guest-access";

const KEY = "radar-guest-entry";

export function WelcomeGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { settings, loaded } = useRadarStore();
  const guestEnabled = isGuestEntryEnabled(settings.guestEntryEnabled);
  const [guest, setGuest] = useState<boolean | null>(null);

  useEffect(() => {
    setGuest(sessionStorage.getItem(KEY) === "1");
  }, []);

  if (guest === null || loading || !loaded) return null;
  if (canEnterHome(Boolean(user), guest, guestEnabled)) return <>{children}</>;

  const enterGuest = () => {
    if (!guestEnabled) return;
    sessionStorage.setItem(KEY, "1");
    window.dispatchEvent(new Event("radar-guest-entry"));
    setGuest(true);
  };

  return <EntryScreen onGuest={enterGuest} />;
}

export function EntryScreen({ onGuest = () => undefined }: { onGuest?: () => void }) {
  const { settings } = useRadarStore();
  const { tx } = useI18n();
  const signinProps = useHomeBlockProps("entry", "entry-signin");
  const guestProps = useHomeBlockProps("entry", "entry-guest");
  const titleProps = useHomeBlockProps("entry", "entry-title");
  const subtitleProps = useHomeBlockProps("entry", "entry-subtitle");
  const choiceProps = useHomeBlockProps("entry", "entry-choice");
  const guestEnabled = isGuestEntryEnabled(settings.guestEntryEnabled);
  const signin = (
    <Link
      to="/auth"
      search={{ to: "/" }}
      className="flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-sm font-medium text-primary-foreground hover:opacity-90"
    >
      <LogIn className="h-4 w-4" />
      {signinProps.label || tx("Sign in with an account")}
    </Link>
  );
  const guestButton = guestEnabled ? (
    <Button
      type="button"
      variant="outline"
      onClick={onGuest}
      className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-background px-4 py-3 text-sm font-medium text-foreground hover:bg-muted"
    >
      <UserRound className="h-4 w-4" />
      {guestProps.label || tx("Continue as guest")}
    </Button>
  ) : null;
  return (
    <HomeScreenLayout
      screen="entry"
      builtins={{
        "entry-logo": (
          <SiteBrandLogo
            src={settings.logo}
            alt={settings.title}
            className="mx-auto h-auto w-[16rem] mb-4 max-w-full shrink-0 object-contain sm:mb-6 sm:w-[23rem]"
          />
        ),
        "entry-title": (
          <span className="crt-entry-title font-brand max-w-full break-words text-4xl font-semibold leading-tight text-foreground sm:text-5xl">
            {titleProps.title || settings.title}
          </span>
        ),
        "entry-subtitle": (
          <span className="crt-entry-tagline mt-1.5 max-w-full break-words text-sm leading-snug text-muted-foreground sm:text-base">
            {subtitleProps.text || tx("EA Tools built by EA, for EA")}
          </span>
        ),
        "entry-choice": (
          <p className="mt-2 text-sm text-muted-foreground">
            {choiceProps.text || tx("Choose how you want to continue")}
          </p>
        ),
        "entry-signin": signin,
        "entry-guest": guestButton,
      }}
    >
      <LoginFrame>
        <div className="w-full px-1 py-2 text-center">
          <p className="mt-2 text-sm text-muted-foreground">
            {tx("Choose how you want to continue")}
          </p>
          <div className="mt-8 space-y-3">
            {signin}
            {guestButton}
          </div>
        </div>
      </LoginFrame>
    </HomeScreenLayout>
  );
}
