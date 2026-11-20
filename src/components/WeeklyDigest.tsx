import { useI18n } from "@/lib/i18n";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  previewWeeklyDigest,
  testWeeklyDigest,
  weeklyDigestEmailAvailable,
} from "@/lib/weekly-digest.functions";
import { Button } from "./ui/button";
import {
  SettingRow,
  SettingsActions,
  SettingsCard,
  SettingsSubheading,
} from "@/components/manage/settings-ui";
import { Switch } from "./ui/switch";

export function WeeklyDigestPreference() {
  const { tx } = useI18n();
  const { user } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [emailOn, setEmailOn] = useState(false);
  const [emailAvailable, setEmailAvailable] = useState(false);
  const emailStatus = useServerFn(weeklyDigestEmailAvailable);
  useEffect(() => {
    if (!user) return;
    emailStatus()
      .then((r) => setEmailAvailable(r.available))
      .catch(() => setEmailAvailable(false));
    // The column is deployed only via the managed migration; never silently emulate it locally.
    void supabase
      .from("notification_preferences")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error) {
          setEnabled(data?.weekly_digest === true);
          setEmailOn(data?.weekly_digest_email === true);
          setReady(true);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  const save = async (patch: Record<string, boolean>) => {
    if (!user) return false;
    setBusy(true);
    const { error } = await (supabase as SupabaseClient)
      .from("notification_preferences")
      .upsert({ user_id: user.id, ...patch });
    setBusy(false);
    if (error) toast.error(error.message);
    return !error;
  };
  return (
    <>
      <SettingRow
        label={tx("Weekly digest (in-app)")}
        hint={ready ? tx("A short summary of radar changes each week.") : tx("Migration pending")}
        htmlFor="digest-in-app"
      >
        <Switch
          id="digest-in-app"
          checked={enabled}
          disabled={!ready || busy}
          onCheckedChange={async (value) => {
            if (await save({ weekly_digest: value })) setEnabled(value);
          }}
        />
      </SettingRow>
      {emailAvailable && enabled && (
        <SettingRow
          label={tx("Also email me")}
          hint={tx("At most one email a week.")}
          htmlFor="digest-email"
        >
          <Switch
            id="digest-email"
            checked={emailOn}
            disabled={!ready || busy}
            onCheckedChange={async (value) => {
              if (await save({ weekly_digest_email: value })) setEmailOn(value);
            }}
          />
        </SettingRow>
      )}
    </>
  );
}
export function WeeklyDigestCard() {
  const { tx } = useI18n();
  const preview = useServerFn(previewWeeklyDigest);
  const test = useServerFn(testWeeklyDigest);
  const [content, setContent] = useState<Digest | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (send: boolean) => {
    setBusy(true);
    try {
      if (send) {
        await test();
        toast.success(tx("Sent only to you"));
      } else setContent((await preview()) as Digest);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Error"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsCard
      layout="stack"
      title={tx("Weekly summary")}
      description={
        <>{tx('In-app notification, plus an email copy for people who chose "Also email me".')}</>
      }
    >
      <SettingsActions>
        <Button variant="outline" disabled={busy} onClick={() => void run(false)}>
          {tx("Preview")}
        </Button>
        <Button disabled={busy} onClick={() => void run(true)}>
          {tx("Send test to me")}
        </Button>
      </SettingsActions>
      {content && <DigestPreview d={content} />}
    </SettingsCard>
  );
}

type Digest = {
  since: string;
  until: string;
  moves: { name: string; from: string; to: string; date: string }[];
  added: { id: string; name: string }[];
  requests: { id: string; name: string; status: string }[];
  reviewers: { id: string; pending: number; overdue: number }[];
};
function DigestPreview({ d }: { d: Digest }) {
  const { tx } = useI18n();
  const ring = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);
  const fmt = (s: string) =>
    new Date(s).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Riyadh",
    });
  const pending = d.reviewers.reduce((n, r) => n + r.pending, 0);
  const overdue = d.reviewers.reduce((n, r) => n + r.overdue, 0);
  const none = <p className="text-sm text-muted-foreground">{tx("Nothing this week")}</p>;
  const Group = ({
    title,
    count,
    children,
  }: {
    title: string;
    count: number;
    children: ReactNode;
  }) => (
    <div className="space-y-1">
      <SettingsSubheading>
        {title} <span className="text-muted-foreground">({count})</span>
      </SettingsSubheading>
      {count ? children : none}
    </div>
  );
  return (
    <div className="space-y-4 rounded-lg border border-border bg-muted/30 p-4">
      <p className="text-sm text-muted-foreground">
        {fmt(d.since)} – {fmt(d.until)}
      </p>
      <Group title={tx("Ring moves")} count={d.moves.length}>
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {d.moves.map((m, i) => (
            <li key={i}>
              {m.name}: {ring(m.from)} → {ring(m.to)}
            </li>
          ))}
        </ul>
      </Group>
      <Group title={tx("Technologies added")} count={d.added.length}>
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {d.added.map((a) => (
            <li key={a.id}>{a.name}</li>
          ))}
        </ul>
      </Group>
      <Group title={tx("New requests")} count={d.requests.length}>
        <ul className="list-disc space-y-1 ps-5 text-sm">
          {d.requests.map((r) => (
            <li key={r.id}>
              {r.name} <span className="text-muted-foreground">· {r.status}</span>
            </li>
          ))}
        </ul>
      </Group>
      <div className="space-y-1 text-sm">
        <SettingsSubheading>{tx("Reviews")}</SettingsSubheading>
        <p>{tx("{pending} pending · {overdue} overdue", { pending, overdue })}</p>
      </div>
    </div>
  );
}
