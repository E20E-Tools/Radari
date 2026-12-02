import { guardFeatureRoute } from "@/lib/feature-provider";
import { FollowScopes } from "@/components/FollowScopes";
import { PersonalEmailPreferences } from "@/components/PersonalEmailPreferences";
import { FeatureGate } from "@/lib/feature-provider";
import { PageHeading } from "@/components/PageHeading";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useFollows } from "@/lib/follows";
import { FollowDigestCard } from "@/components/ai-tools/FollowDigestCard";
import { useRadarStore } from "@/lib/radar-store";
import { Button } from "@/components/ui/button";
import { EvaluationDigestLinks } from "@/components/EvaluationDigestLinks";
import { FeedbackDigestLinks } from "@/components/FeedbackDigestLinks";
import {
  DEFAULT_PREFS,
  NOTIFY_KINDS,
  buildDigest,
  emailState,
  sanitizePrefs,
  type NotificationRow,
  type NotifyKind,
  type Prefs,
} from "@/lib/notifications";
import { typedRpc } from "@/lib/typed-rpc";

export const Route = createFileRoute("/_authenticated/notifications")({
  staticData: { sitemap: false, feature: "follows" },
  beforeLoad: () => guardFeatureRoute("follows"),
  head: () => ({
    meta: [
      { title: "Notifications — Tech Radar" },
      { name: "description", content: "Your radar notifications, digests and follow preferences." },
      { property: "og:title", content: "Notifications — Tech Radar" },
      { property: "og:description", content: "Manage notifications for technologies you follow." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NotificationsPage,
});

const KIND_LABEL = {
  ring: "Ring changes",
  section: "Section changes",
  security: "Security approval",
  status: "Status changes",
  removed: "Removed from radar",
  updated: "Other updates",
  edition: "New editions",
} as const satisfies Record<NotifyKind, string>;

function NotificationsPage() {
  const { user } = useAuth();
  const { tx, fmtDate } = useI18n();
  const { ids, toggle } = useFollows();
  const [kindFilter, setKindFilter] = useState<string>("all");
  const { items } = useRadarStore();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [rows, setRows] = useState<NotificationRow[]>([]);

  useEffect(() => {
    if (!user) return;
    void supabase
      .from("notification_preferences")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setPrefs(sanitizePrefs(data));
      });
    void supabase
      .from("notifications")
      .select(
        "id,kind,item_id,title_en,delivery,email_status,read_at,created_at,evaluation_items,feedback_items,request_id",
      )
      .order("created_at", { ascending: false })
      .limit(100)
      .then(({ data }) => setRows((data ?? []) as unknown as NotificationRow[]));
  }, [user]);

  const save = async (next: Prefs) => {
    if (!user) return;
    setPrefs(next);
    const { error } = await supabase
      .from("notification_preferences")
      .upsert({ user_id: user.id, ...next, updated_at: new Date().toISOString() });
    if (error) toast.error(tx("Could not save preferences"));
    else toast.success(tx("Preferences saved"));
  };
  const name = (id: string) => {
    const i = items.find((x) => x.id === id);
    return i ? (i.name ?? "") : id;
  };
  const digest = prefs.digest === "off" ? [] : buildDigest(rows, prefs.digest);
  const email = emailState(prefs);

  return (
    <div dir={"ltr"} className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <PageHeading quiet>{tx("Notifications")}</PageHeading>

      <section className="space-y-3 rounded-lg border border-border bg-card p-4">
        <h2 className="font-semibold">{tx("Preferences")}</h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={prefs.instant}
            onChange={(e) => void save({ ...prefs, instant: e.target.checked })}
          />
          {tx("Show instant in-app alerts")}
        </label>
        <label className="flex items-center gap-2 text-sm">
          {tx("Digest")}
          <select
            className="rounded-md border border-input bg-background px-2 py-1"
            value={prefs.digest}
            onChange={(e) => void save({ ...prefs, digest: e.target.value as Prefs["digest"] })}
          >
            <option value="off">{tx("Off")}</option>
            <option value="daily">{tx("Daily")}</option>
            <option value="weekly">{tx("Weekly")}</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={prefs.email_requested}
            onChange={(e) => void save({ ...prefs, email_requested: e.target.checked })}
          />
          {tx("Also send by email")}
        </label>
        {email === "unavailable" && (
          <p className="rounded-md border border-border bg-muted p-2 text-xs">
            {tx(
              "Email is not available yet: no email provider is connected. Nothing is sent by email; you still get in-app notifications.",
            )}
          </p>
        )}
        <fieldset className="flex flex-wrap gap-x-4 gap-y-2">
          <legend className="mb-1 text-sm">{tx("Notify me about")}</legend>
          {NOTIFY_KINDS.map((k) => (
            <label key={k} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={prefs.kinds.includes(k)}
                onChange={(e) =>
                  void save({
                    ...prefs,
                    kinds: e.target.checked
                      ? [...prefs.kinds, k]
                      : prefs.kinds.filter((x) => x !== k),
                  })
                }
              />
              {tx(KIND_LABEL[k])}
            </label>
          ))}
        </fieldset>
        <Button
          variant={prefs.unsubscribed_all ? "default" : "outline"}
          size="sm"
          onClick={() => void save({ ...prefs, unsubscribed_all: !prefs.unsubscribed_all })}
        >
          {prefs.unsubscribed_all ? tx("Resume all notifications") : tx("Unsubscribe from all")}
        </Button>
      </section>

      {/* Weekly digest and request emails (moved here from Settings on 1 Dec 2026). */}
      <PersonalEmailPreferences />

      <FeatureGate feature="follows">
        <FollowScopes />
      </FeatureGate>

      <section className="space-y-2 rounded-lg border border-border bg-card p-4">
        <h2 className="font-semibold">{tx("Technologies you follow")}</h2>
        <FollowDigestCard ids={ids} />
        {!ids.length && (
          <p className="text-sm text-muted-foreground">
            {tx("You are not following any technology.")}
          </p>
        )}
        <ul className="divide-y divide-border">
          {ids.map((id) => {
            const muted = prefs.muted_item_ids.includes(id);
            return (
              <li
                key={id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <Link to="/tech/$itemId" params={{ itemId: id }} className="hover:underline">
                  {name(id)}
                </Link>
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void save({
                        ...prefs,
                        muted_item_ids: muted
                          ? prefs.muted_item_ids.filter((x) => x !== id)
                          : [...prefs.muted_item_ids, id],
                      })
                    }
                  >
                    {muted ? tx("Unmute") : tx("Mute")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => toggle(id)}>
                    {tx("Unfollow")}
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {prefs.digest !== "off" && (
        <section className="space-y-2 rounded-lg border border-border bg-card p-4">
          <h2 className="font-semibold">
            {prefs.digest === "daily" ? tx("Today's digest") : tx("This week's digest")}
          </h2>
          {!digest.length ? (
            <p className="text-sm text-muted-foreground">{tx("Nothing new in this period.")}</p>
          ) : (
            <ul className="text-sm">
              {digest.map((g) => (
                <li key={g.key}>
                  {g.latest.title_en ?? ""}
                  {g.count > 1 ? ` (+${g.count - 1})` : ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="space-y-2 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{tx("All notifications")}</h2>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void typedRpc(supabase, "notifications_mark_read", { _ids: null }).then(() =>
                setRows((p) =>
                  p.map((r) => ({ ...r, read_at: r.read_at ?? new Date().toISOString() })),
                ),
              )
            }
          >
            {tx("Mark all read")}
          </Button>
        </div>
        {rows.length > 0 && (
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label={tx("Filter notifications")}
          >
            {(
              [
                ["all", tx("All"), rows.length],
                ["unread", tx("Unread"), rows.filter((r) => !r.read_at).length],
                ...[...new Set(rows.map((r) => r.kind ?? "other"))].map(
                  (k) =>
                    [
                      k,
                      tx(
                        (KIND_LABEL as Record<string, string>)[k] ??
                          k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
                      ),
                      rows.filter((r) => (r.kind ?? "other") === k).length,
                    ] as const,
                ),
              ] as const
            ).map(([k, text, n]) => (
              <button
                key={k}
                type="button"
                aria-pressed={kindFilter === k}
                onClick={() => setKindFilter(k)}
                className={`rounded-full border px-3 py-1 text-xs ${kindFilter === k ? "border-primary bg-primary/10 font-medium" : "border-border"}`}
              >
                {text} <span className="tabular-nums text-muted-foreground">{n}</span>
              </button>
            ))}
          </div>
        )}
        {!rows.length && (
          <p className="text-sm text-muted-foreground">{tx("No notifications yet.")}</p>
        )}
        <ul className="divide-y divide-border">
          {rows
            .filter((r) =>
              kindFilter === "all"
                ? true
                : kindFilter === "unread"
                  ? !r.read_at
                  : (r.kind ?? "other") === kindFilter,
            )
            .map((r) => (
              <li
                key={r.id}
                className={`py-2 text-sm ${r.read_at ? "text-muted-foreground" : "font-medium"}`}
              >
                {r.request_id ? (
                  <Link
                    to="/requests/$requestId"
                    params={{ requestId: r.request_id }}
                    className="hover:underline"
                  >
                    {r.title_en ?? ""}
                  </Link>
                ) : r.kind === "committee" ? (
                  <Link
                    to="/manage/committee"
                    search={{ tab: "pipeline" }}
                    className="hover:underline"
                  >
                    {r.title_en ?? ""}
                  </Link>
                ) : (
                  (r.title_en ?? "")
                )}
                <EvaluationDigestLinks row={r} />
                <FeedbackDigestLinks row={r} />
                <div className="text-xs text-muted-foreground">
                  {fmtDate(r.created_at, { dateStyle: "medium", timeStyle: "short" })}
                  {r.email_status === "unavailable"
                    ? ` · ${tx("email not sent (no provider)")}`
                    : ""}
                </div>
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}
