import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { LoginFrame } from "@/components/LoginFrame";

export const Route = createFileRoute("/reset-password")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Reset password — E20E Tools Technology Radar" },
      { name: "description", content: "Choose a new password for your radar account." },
      { property: "og:title", content: "Reset password — E20E Tools Technology Radar" },
      { property: "og:description", content: "Choose a new password for your radar account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

const field =
  "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";

function ResetPasswordPage() {
  const { tx } = useI18n();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (window.location.hash.includes("type=recovery")) setReady(true);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (password !== confirm) return setMsg(tx("Passwords do not match."));
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(tx("Your password has been changed."));
    setTimeout(() => navigate({ to: "/manage", replace: true }), 1200);
  };

  return (
    <LoginFrame>
      <div className="mx-auto max-w-sm pb-12">
        <h1 className="font-display text-2xl font-semibold text-foreground">
          {tx("Set a new password")}
        </h1>
        {!ready ? (
          <p className="mt-6 text-sm text-muted-foreground">
            {tx("Open this page from the link sent to your email.")}
          </p>
        ) : (
          <form onSubmit={submit} className="mt-6 grid gap-3">
            <label className="text-sm text-foreground">
              {tx("New password")}
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={field}
              />
            </label>
            <label className="text-sm text-foreground">
              {tx("Confirm password")}
              <input
                type="password"
                required
                minLength={6}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={field}
              />
            </label>
            <Button
              variant="ghost"
              disabled={busy}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {tx("Save password")}
            </Button>
          </form>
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
