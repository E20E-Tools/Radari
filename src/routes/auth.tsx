import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { LoginFrame } from "@/components/LoginFrame";
import { useRadarStore } from "@/lib/radar-store";
import { MfaGate } from "@/components/MfaGate";
import { recoverySignIn, recoveryMfaPassed } from "@/lib/recovery.functions";
import { getSsoDomain } from "@/lib/sso.functions";
import { requestPasswordReset } from "@/lib/password-reset.functions";
import { useFeature } from "@/lib/feature-provider";
import { RECOVERY_MFA_KEY } from "@/components/AdminMfaRequired";
import { Eye, EyeOff } from "lucide-react";
import {
  signInDestination,
  safeRedirect,
  type SafePath,
  passwordSignInMessage,
} from "@/lib/auth-access";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/auth")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Sign in — Tech Radar" },
      { name: "description", content: "Sign in to your Technology Radar account." },
      { property: "og:title", content: "Sign in — Tech Radar" },
      { property: "og:description", content: "Sign in to your Technology Radar account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { to?: SafePath; recovery?: true } => {
    const to = safeRedirect(s["to"]);
    return {
      ...(to ? { to } : {}),
      ...(s["recovery"] === true || s["recovery"] === "1" ? { recovery: true as const } : {}),
    };
  },
  component: AuthPage,
});

const field =
  "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";

function AuthPage() {
  const { user, loading, canEdit } = useAuth();
  const navigate = useNavigate();
  const { tx } = useI18n();
  const search = Route.useSearch();
  const [email, setEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { settings } = useRadarStore();
  const ssoFeature = useFeature("sso");
  const ssoOnly = ssoFeature.allowed && !!settings.ssoEnforced && !!settings.ssoEnabled;
  const passwordHidden = ssoOnly && !search.recovery;
  const recovery = ssoOnly && !!search.recovery;
  const [mfaPending, setMfaPending] = useState(false);
  useEffect(() => {
    if (sessionStorage.getItem(RECOVERY_MFA_KEY)) setMfaPending(true);
  }, []);

  useEffect(() => {
    if (!loading && user && !mfaPending)
      navigate({ to: signInDestination(search.to, canEdit), replace: true });
  }, [user, loading, navigate, search.to, mfaPending, canEdit]);

  const trMsg = (m: string | null) => (m ? tx(m as Parameters<typeof tx>[0]) : null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (recovery) {
        const r = await recoverySignIn({ data: { email, password } });
        if (!r.ok) {
          setMsg(
            r.error === "rate_limited" ? trMsg(r.message) : tx("Email or password is incorrect"),
          );
          return;
        }
        sessionStorage.setItem(RECOVERY_MFA_KEY, "1");
        setMfaPending(true);
        const { error } = await supabase.auth.setSession({
          access_token: r.access_token,
          refresh_token: r.refresh_token,
        });
        if (error) {
          sessionStorage.removeItem(RECOVERY_MFA_KEY);
          setMfaPending(false);
          setMsg(trMsg(passwordSignInMessage(error)));
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        setMsg(trMsg(passwordSignInMessage(error)));
      }
    } catch {
      setMsg(tx("Could not sign in. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const sso = async () => {
    setMsg(null);
    try {
      const { domain } = await getSsoDomain();
      const { data, error } = await supabase.auth.signInWithSSO({
        domain,
        options: { redirectTo: window.location.origin + "/auth" },
      });
      if (error || !data?.url) return setMsg(tx("Company SSO is not set up for this domain yet."));
      window.location.href = data.url;
    } catch {
      return setMsg(tx("Company SSO is not set up for this domain yet."));
    }
  };

  if (mfaPending && user)
    return (
      <LoginFrame>
        <MfaGate
          onPassed={async () => {
            const r = await recoveryMfaPassed();
            if (!r.ok) return;
            sessionStorage.removeItem(RECOVERY_MFA_KEY);
            setMfaPending(false);
          }}
        />
      </LoginFrame>
    );

  return (
    <LoginFrame>
      <div className="crt-auth-content mx-auto max-w-sm">
        <h1 className="font-display text-2xl font-semibold text-foreground">{tx("Sign in")}</h1>
        {settings.ssoEnabled && ssoFeature.allowed && (
          <div className="mt-4 grid gap-2">
            <Button onClick={sso} className="min-h-11">
              {tx("Company SSO (Active Directory)")}
            </Button>
          </div>
        )}
        {!passwordHidden && (
          <>
            {settings.ssoEnabled && ssoFeature.allowed && (
              <div className="my-3 text-center text-xs text-muted-foreground">{tx("or")}</div>
            )}
            <form onSubmit={submit} className="mt-4 grid gap-3">
              <label className="text-sm text-foreground">
                {tx("Email")}
                <input
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={field}
                />
              </label>
              <label className="text-sm text-foreground">
                {tx("Password")}
                <span className="relative block">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${field} pe-12`}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    className="absolute end-1 top-1 size-9"
                    aria-label={showPassword ? tx("Hide password") : tx("Show password")}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </Button>
                </span>
              </label>
              <Button type="submit" disabled={busy} className="min-h-11">
                {tx("Sign in")}
              </Button>
            </form>
            {!recovery && (
              <Button
                variant="link"
                type="button"
                disabled={busy}
                onClick={async () => {
                  setMsg(null);
                  if (!email) {
                    setMsg(tx("Enter your email first."));
                    return;
                  }
                  setBusy(true);
                  await requestPasswordReset({ data: { email } }).catch(() => undefined);
                  setBusy(false);
                  setMsg(tx("If this email has an account, a password reset link has been sent."));
                }}
                className="mt-1 min-h-11 px-0 text-sm"
              >
                {tx("Forgot password?")}
              </Button>
            )}
          </>
        )}
        {passwordHidden && (
          <a
            href="/auth?recovery=1"
            className="mt-4 block text-xs text-muted-foreground hover:underline"
          >
            {tx("Admin recovery sign-in")}
          </a>
        )}
        {msg && (
          <p role="alert" className="mt-4 text-sm text-muted-foreground">
            {msg}
          </p>
        )}
      </div>
    </LoginFrame>
  );
}
