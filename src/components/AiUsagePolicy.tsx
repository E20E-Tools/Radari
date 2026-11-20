import { useState } from "react";
import { ShieldCheck, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { UsageSummary } from "@/lib/ai-budget-view";
import { useI18n } from "@/lib/i18n";

type Limits = UsageSummary["settings"];

export function AiUsagePolicy() {
  const { tx } = useI18n();
  const num = (n: number) => n.toLocaleString("en-US");
  const [limits, setLimits] = useState<Limits | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    setLoading(true);
    setFailed(false);
    const { data, error } = await supabase.rpc("ai_usage_policy");
    if (error || !data) {
      setFailed(true);
      setLimits(null);
    } else setLimits(data as unknown as Limits);
    setLoading(false);
  };
  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) void load();
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={tx("AI usage policy")}
          title={tx("AI usage policy")}
        >
          <ShieldCheck className="size-4" />
          <span>{tx("Usage policy")}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-lg">
        <DialogHeader className="pe-6 text-start">
          <DialogTitle>{tx("AI usage & acceptable-use policy")}</DialogTitle>
          <DialogDescription>
            {tx(
              "Applies to every AI service on this Technology Radar, including assistant answers and technology recommendations.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-5 text-sm text-foreground">
          <section className="space-y-2">
            <h3 className="font-semibold">{tx("Acceptable use")}</h3>
            <p>
              {tx(
                "Use AI for radar technologies, enterprise technology evaluation, software architecture and site workflows. An active signed-in account is required.",
              )}
            </p>
            <p>
              {tx(
                "Do not request illegal activity, credential theft, malicious exploitation, unrelated content or attempts to bypass safeguards. Do not submit passwords, API keys, confidential personal data or information you are not authorised to share with an AI provider.",
              )}
            </p>
            <p>
              {tx(
                "AI can make mistakes. Verify recommendations and sources; AI advice does not approve requests or change the radar. The final decision stays with the administrator.",
              )}
            </p>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{tx("Current usage limits")}</h3>
            <p>
              {tx(
                "Admins and editors have no personal per-minute, daily or monthly request-count quota. Site-wide limits, concurrency, request-size limits and acceptable-use safeguards still apply to them.",
              )}
            </p>
            {loading && <p role="status">{tx("Loading current limits…")}</p>}
            {failed && (
              <div role="alert">
                <p>
                  {tx(
                    "Current limits could not be loaded. Enforcement remains active; no default values are shown.",
                  )}
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
                  <RefreshCw className="size-4" />
                  {tx("Retry")}
                </Button>
              </div>
            )}
            {limits && (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">{tx("Other signed-in users")}</dt>
                  <dd>
                    {tx("{a} requests/minute · {b} daily · {c} monthly", {
                      a: limits.user_per_minute,
                      b: limits.user_daily,
                      c: num(limits.user_monthly),
                    })}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{tx("Whole site, including staff")}</dt>
                  <dd>
                    {tx("{a} daily · {b} monthly", {
                      a: num(limits.org_daily),
                      b: num(limits.org_monthly),
                    })}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{tx("Simultaneous requests")}</dt>
                  <dd>
                    {tx("{a} per account · {b} site-wide", {
                      a: limits.user_concurrent,
                      b: limits.org_concurrent,
                    })}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{tx("Request size & time")}</dt>
                  <dd>
                    {tx("{a} characters at admission · {b}s timeout", {
                      a: num(limits.max_input_chars),
                      b: limits.timeout_ms / 1000,
                    })}
                  </dd>
                </div>
              </dl>
            )}
            <p>
              {tx(
                "Daily and monthly counters reset at the database's day and month boundaries. Admitted requests count even if the provider fails; retries can also consume provider credits. Different AI tools may have smaller input limits or different answer sizes.",
              )}
            </p>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{tx("Temporary pauses & suspensions")}</h3>
            <p>
              {tx(
                "5 scope or unsafe-use violations within 10 minutes, or 10 rate/concurrency denials within one minute, suspend AI access for 15 minutes. Low-confidence scope detections count half as much. The suspension affects AI only, not the rest of the site.",
              )}
            </p>
            <p>
              {tx(
                "Detection is automated and may be wrong. Wait for expiry or ask an administrator to review the suspension; early releases are audited.",
              )}
            </p>
            {limits && (
              <p>
                {tx(
                  "The provider is paused after {n} consecutive failures for {s} seconds. Quota pauses last until the relevant counter resets.",
                  { n: limits.breaker_failures, s: limits.breaker_cooldown_s },
                )}
              </p>
            )}
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{tx("Cost & privacy limitations")}</h3>
            {limits && (
              <p>
                {limits.org_monthly_usd > 0
                  ? tx(
                      "The site stops new admissions once recorded monthly provider costs reach ${amount}.",
                      { amount: Number(limits.org_monthly_usd).toFixed(2) },
                    )
                  : tx(
                      "The recorded-dollar spending gate is disabled; request-count and safety limits still apply.",
                    )}
              </p>
            )}
            <p>
              {tx(
                "This is not a guaranteed invoice cap: only costs reported and recorded by the provider are counted. AI Gateway credits and unreported provider costs may be absent; requests already running can exceed the recorded threshold. Manage provider credits and billing separately.",
              )}
            </p>
            <p>
              {tx(
                "AI receives your submitted text and relevant public radar context. Security events store violation codes and times, not question text.",
              )}
              {limits &&
                ` ${
                  limits.log_prompts
                    ? tx("Question-text logging is currently enabled.")
                    : tx("Question-text logging is currently disabled.")
                }`}{" "}
              {tx("Conversation history may remain in your browser until cleared or you sign out.")}
            </p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
