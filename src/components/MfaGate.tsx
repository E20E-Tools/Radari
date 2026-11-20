import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { needsMfa } from "@/lib/auth-access";

/** Asks admins to enrol or verify an authenticator-app code before managing. */
export function MfaGate({ onPassed }: { onPassed: () => void }) {
  const { tx } = useI18n();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!needsMfa({ policy: true, isAdmin: true, aal: aal?.currentLevel })) return onPassed();
      const { data } = await supabase.auth.mfa.listFactors();
      const verified = data?.totp?.find((f) => f.status === "verified");
      if (verified) setFactorId(verified.id);
      setReady(true);
    })();
  }, [onPassed]);

  const enrol = async () => {
    setMsg("");
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp" });
    if (error) return setMsg(error.message);
    setFactorId(data.id);
    setQr(data.totp.qr_code);
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    if (error) return setMsg(tx("Incorrect code, try again."));
    onPassed();
  };

  if (!ready) return <p className="p-8 text-sm text-muted-foreground">…</p>;
  return (
    <div className="mx-auto max-w-sm px-4 py-12">
      <h1 className="flex items-center gap-2 font-display text-xl font-semibold text-foreground">
        <ShieldCheck className="size-5" />
        {tx("Two-step verification")}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {tx("Administration requires a code from your authenticator app.")}
      </p>
      {!factorId && (
        <Button className="mt-4" onClick={enrol}>
          {tx("Set up authenticator app")}
        </Button>
      )}
      {qr && (
        <img src={qr} alt={tx("Authenticator QR code")} className="mt-4 size-48 rounded bg-card" />
      )}
      {factorId && (
        <form onSubmit={verify} className="mt-4 grid gap-3">
          <label className="text-sm text-foreground">
            {"6-digit code"}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </label>
          <Button type="submit">{tx("Verify")}</Button>
        </form>
      )}
      {msg && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {msg}
        </p>
      )}
    </div>
  );
}
