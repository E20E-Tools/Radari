import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, CircleAlert, Eye, Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { getEmailCenter, sendEmailToMe, setEmailTopic } from "@/lib/email-center.functions";
import { EMAIL_TOPICS, type EmailTopic } from "@/lib/email-center";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { SettingsCard } from "../settings-ui";

const HOW: Record<EmailTopic["delivery"], string> = {
  bridge: "Email copy of the in-app notification, for people who ticked “Also email me”.",
  committee: "Committee mail — released in Settings → Committee.",
  job: "Its own scheduled job.",
  auth: "Sent by Supabase Auth.",
  manual: "Sent by a person from the page.",
};
const CODE: Record<string, string> = {
  not_configured: "Email is not set up yet: add RESEND_API_KEY and COMMITTEE_FROM_EMAIL in Vercel.",
  no_address: "Your account has no email address.",
  no_recipients: "Your address is not allowed to receive mail (test account).",
};

/** Settings → Workflow → Email: every email the radar sends, with a switch, a preview and a test. */
export default function EmailSection() {
  const { isAdmin } = useAuth();
  const { tx, tl } = useI18n();
  const qc = useQueryClient();
  const load = useServerFn(getEmailCenter);
  const save = useServerFn(setEmailTopic);
  const test = useServerFn(sendEmailToMe);
  const q = useQuery({ queryKey: ["email-center"], queryFn: () => load(), enabled: isAdmin });
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!isAdmin) return null;
  const on = (k: string) => q.data?.topics.find((t) => t.key === k)?.enabled ?? false;
  return (
    <div className="manage-cards space-y-5">
      <SettingsCard title={tx("Email delivery")}>
        {q.isPending ? (
          <p className="text-sm text-muted-foreground">{tx("Checking…")}</p>
        ) : q.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {tx("Could not load the email settings.")}
          </p>
        ) : q.data?.provider ? (
          <p className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="size-4 text-success" aria-hidden />
            {tx(
              "The email provider is set up. Topics below send only when switched on and their job is scheduled.",
            )}
          </p>
        ) : (
          <div className="space-y-1 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <CircleAlert className="size-4 text-warning" aria-hidden />
              {tx("No email is sent yet: the email provider is not set up.")}
            </p>
            <p className="text-muted-foreground">
              {tx(
                "Add RESEND_API_KEY and COMMITTEE_FROM_EMAIL in Vercel → Settings → Environment Variables, then redeploy. Until then everything stays in-app.",
              )}
            </p>
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        layout="stack"
        title={tx("Email topics")}
        description={tx(
          "Every topic is off until you switch it on. People still choose for themselves in Notifications whether they want email copies.",
        )}
      >
        <ul className="divide-y divide-border rounded-xl border border-border">
          {EMAIL_TOPICS.map((t) => (
            <li key={t.key} className="space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-semibold">
                    <Mail className="size-4 text-primary" aria-hidden />
                    {tl(t.title)}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">{tx("To:")}</span> {tl(t.who)} ·{" "}
                    <span className="font-medium text-foreground">{tx("When:")}</span> {tl(t.when)}
                  </p>
                  <p className="text-xs text-muted-foreground">{tl(HOW[t.delivery])}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-expanded={preview === t.key}
                    onClick={() => setPreview((p) => (p === t.key ? null : t.key))}
                  >
                    <Eye className="size-4" /> {tx("Preview")}
                  </Button>
                  {t.delivery !== "auth" && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === t.key}
                      onClick={async () => {
                        setBusy(t.key);
                        try {
                          const r = await test({ data: { topic: t.key } });
                          if (r.ok) toast.success(tx("Test sent to your own address."));
                          else toast.error(tl(CODE[r.code] ?? "The test could not be sent."));
                        } catch {
                          toast.error(tx("The test could not be sent."));
                        } finally {
                          setBusy(null);
                        }
                      }}
                    >
                      <Send className="size-4" /> {tx("Send test to me")}
                    </Button>
                  )}
                  {t.switchable ? (
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <Switch
                        checked={on(t.key)}
                        disabled={q.isPending || busy === `s-${t.key}`}
                        onCheckedChange={async (v) => {
                          setBusy(`s-${t.key}`);
                          try {
                            await save({ data: { key: t.key, enabled: v } });
                            await qc.invalidateQueries({ queryKey: ["email-center"] });
                          } catch {
                            toast.error(tx("Could not save the switch."));
                          } finally {
                            setBusy(null);
                          }
                        }}
                      />
                      {on(t.key) ? tx("On") : tx("Off")}
                    </label>
                  ) : t.delivery === "committee" ? (
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/manage" search={{ section: "requests-review", tab: "committee" }}>
                        {q.data?.committeeReleased ? tx("Released") : tx("Held — open Committee")}
                      </Link>
                    </Button>
                  ) : null}
                </div>
              </div>
              {preview === t.key && (
                <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
                  <p className="font-medium">
                    {tx("Subject:")} {t.sample.subject}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{t.sample.body}</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      </SettingsCard>
    </div>
  );
}
