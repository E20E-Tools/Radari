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
import { useI18n } from "@/lib/i18n";

/** Shape returned by ai_usage_policy(). */
type Limits = { user_daily: number; applies_to: "non_admins" };

export function AiUsagePolicy() {
  const { tx } = useI18n();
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
            <h3 className="font-semibold">{tx("Current usage limit")}</h3>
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
              <p>
                {tx(
                  "Each signed-in user who is not an admin can make {n} AI requests per day. Admins and the site's own AI services have no limit.",
                  { n: limits.user_daily.toLocaleString("en-US") },
                )}
              </p>
            )}
            <p>
              {tx(
                "The daily counter resets at the database's day boundary. Admitted requests count even if the provider fails.",
              )}
            </p>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{tx("Temporary pauses & suspensions")}</h3>
            <p>
              {tx(
                "To stop abuse, one account can run at most two answers at once and six per minute. 5 scope or unsafe-use violations within 10 minutes, or 10 of these denials within one minute, suspend AI access for 15 minutes. The suspension affects AI only, not the rest of the site.",
              )}
            </p>
            <p>
              {tx(
                "Detection is automated and may be wrong. Wait for expiry or ask an administrator to review the suspension; early releases are audited.",
              )}
            </p>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold">{tx("Privacy")}</h3>
            <p>
              {tx(
                "AI receives your submitted text and relevant radar context. The site records that a request was made and how many tokens it used, never the question text. Security events store violation codes and times only.",
              )}{" "}
              {tx("Conversation history may remain in your browser until cleared or you sign out.")}
            </p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
