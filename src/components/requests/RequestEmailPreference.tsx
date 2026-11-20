import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";

/**
 * "Request updates" email opt-in (own notification_preferences row under RLS). Emails are queued
 * only after the administrator turns the service on and the live-delivery hold is released.
 */
export function RequestEmailPreference({ compact = false }: { compact?: boolean }) {
  const { tx } = useI18n();
  const { user } = useAuth();
  const live = useFeature("request_update_email").allowed;
  const [on, setOn] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) return;
    void (supabase as SupabaseClient)
      .from("notification_preferences")
      .select("request_email")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) return;
        setOn((data as { request_email?: boolean } | null)?.request_email === true);
        setReady(true);
      });
  }, [user]);
  if (!user || !ready) return null;
  const hint = live
    ? tx("Email me a copy of each stage change on my requests.")
    : tx("Saved now; emails start once an administrator turns on request update emails.");
  return (
    <div
      className={`flex items-center justify-between gap-3 ${compact ? "rounded-lg border border-border bg-card px-3 py-2" : "py-3"}`}
    >
      <label htmlFor="request-email-pref" className="min-w-0 text-sm">
        <span className="block font-medium">{tx("Request updates by email")}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </label>
      <Switch
        id="request-email-pref"
        checked={on}
        disabled={busy}
        onCheckedChange={async (value) => {
          setBusy(true);
          const { error } = await (supabase as SupabaseClient)
            .from("notification_preferences")
            .upsert({ user_id: user.id, request_email: value });
          setBusy(false);
          if (error) toast.error(tx("Couldn't save your email preference."));
          else setOn(value);
        }}
      />
    </div>
  );
}
