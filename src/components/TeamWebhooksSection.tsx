import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import {
  DangerZone,
  SettingRow,
  SettingsActions,
  SettingsCard,
  SettingsToolbar,
} from "@/components/manage/settings-ui";
import {
  getTeamWebhooks,
  saveTeamWebhook,
  testTeamWebhook,
  deleteTeamWebhook,
  retryDeadWebhook,
} from "@/lib/team-webhooks.functions";
import {
  TEAMS_SECRET_DEFAULT,
  isValidSecretName,
  webhookEvents,
  type WebhookChannel,
  type WebhookEvent,
  type WebhookKind,
} from "@/lib/team-webhooks";

const control =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
const blank = () => ({
  name: "",
  kind: "slack" as WebhookKind,
  url: "",
  urlSecret: TEAMS_SECRET_DEFAULT,
  events: ["ring_move"] as WebhookEvent[],
  enabled: true,
});
type ChannelView = WebhookChannel & { secretConfigured?: boolean };

/** The optional legacy prop keeps the existing manage-page integration compatible. */
export function TeamWebhooksSection() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const { tx, tl } = useI18n();
  const get = useServerFn(getTeamWebhooks);
  const save = useServerFn(saveTeamWebhook);
  const remove = useServerFn(deleteTeamWebhook);
  const retry = useServerFn(retryDeadWebhook);
  const testTeams = useServerFn(testTeamWebhook);
  type Dead = { queueId: number; channel: string; attempts: number; error: string };
  const [saved, setSaved] = useState<{
    channels: ChannelView[];
    pending: number;
    dead: Dead[];
    teamsEnabled?: boolean;
    defaultSecretConfigured?: boolean;
  }>({
    channels: [],
    pending: 0,
    dead: [],
  });
  const [draft, setDraft] = useState<ReturnType<typeof blank> & { id?: string }>(blank);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const load = async () => {
    try {
      setSaved(await get());
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  };
  useEffect(() => {
    void load(); /* initial masked load */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch {
      toast.error("Unable to update channels. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const labels: Record<WebhookEvent, string> = {
    ring_move: "Ring moves",
    added: "Technology added",
    removed: "Technology removed",
    assessment_approved: "Assessment approved",
    committee_decision: tx("Committee decision recorded"),
    request_submitted: tx("Request submitted"),
    request_decided: tx("Request decided"),
    evaluation_summary: tx("Monthly evaluation reminder summary"),
  };
  const TEST_LABEL: Record<string, string> = {
    untested: tx("Not tested"),
    ok: tx("Test passed"),
    failed: tx("Test failed"),
  };
  const sendTest = (c: ChannelView) =>
    void run(async () => {
      const r = await testTeams({ data: { id: c.id } });
      if (r.ok) toast.success(tx("Test message delivered. The channel is ready."));
      else
        toast.error(
          r.error === "missing_secret"
            ? tx("The secret {name} is missing or not a valid Teams address.", {
                name: c.url_secret ?? TEAMS_SECRET_DEFAULT,
              })
            : tx("Test failed ({error}). The channel stays off until a test passes.", {
                error: r.error,
              }),
        );
    });
  const deleteChannel = async (c: (typeof saved.channels)[number]) => {
    if (
      await confirm(
        `Delete channel “${c.name}”? Future notifications will no longer be sent through it. Other channels stay unchanged. Cancel keeps this channel.`,
      )
    )
      void run(async () => {
        await remove({ data: { id: c.id } });
        if (draft.id === c.id) setDraft(blank());
      });
  };
  return (
    <div className="space-y-4">
      {confirmationDialog}
      <SettingsCard
        layout="stack"
        title={tx("Team channel notifications")}
        description={tx("{v} · Pending: {pending}", {
          v: "Named Slack and Teams channels, each with its own events. Saving a Slack channel sends a test ping; Teams channels start sending only after “Send test message” succeeds. URLs stay server-side.",
          pending: saved.pending,
        })}
      >
        <SettingsToolbar label={tx("Channel tools")}>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void load()}>
            {tx("Refresh")}
          </Button>
        </SettingsToolbar>
        {loadError && (
          <p role="alert" className="text-sm text-destructive">
            {tx("Unable to load channels.")}{" "}
            <Button variant="ghost" onClick={() => void load()}>
              {tx("Retry")}
            </Button>
          </p>
        )}
        {saved.channels.some((c) => c.kind === "teams") && saved.teamsEnabled === false && (
          <p role="note" className="rounded-md border border-warning/60 bg-warning/10 p-2 text-sm">
            {tx(
              "Microsoft Teams notifications are switched off in Settings → Services. Tested channels stay quiet until it is on.",
            )}
          </p>
        )}
        {!saved.channels.length && !loadError && (
          <p className="text-sm text-muted-foreground">{tx("No channels configured yet.")}</p>
        )}
        <ul className="divide-y divide-border">
          {saved.channels.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 space-y-1">
                <div className="font-medium">
                  {c.name} · {c.kind === "slack" ? tx("Slack") : tx("Microsoft Teams")} ·{" "}
                  {c.enabled ? tx("Enabled") : tx("Disabled")}
                </div>
                {c.kind === "teams" ? (
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      {tx("Secret")}: <bdi dir="ltr">{c.url_secret}</bdi> ·{" "}
                      {c.secretConfigured ? tx("found") : tx("not found")}
                    </span>
                    <span
                      data-test-status={c.test_status ?? "untested"}
                      className={`rounded-full border px-2 py-0.5 font-medium ${
                        c.test_status === "ok"
                          ? "border-success/50 bg-success/10 text-foreground"
                          : c.test_status === "failed"
                            ? "border-destructive/50 bg-destructive/10 text-foreground"
                            : "border-border bg-muted"
                      }`}
                    >
                      {TEST_LABEL[c.test_status ?? "untested"]}
                    </span>
                  </p>
                ) : (
                  <p dir="ltr" className="break-all text-xs text-muted-foreground">
                    {c.url}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {c.events.map((e) => tl(labels[e])).join(" · ")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    setDraft({
                      id: c.id,
                      name: c.name,
                      kind: c.kind,
                      url: "",
                      urlSecret: c.url_secret ?? TEAMS_SECRET_DEFAULT,
                      events: c.events,
                      enabled: c.enabled,
                    })
                  }
                >
                  {tx("Edit")}
                </Button>
                {c.kind === "teams" && (
                  <Button size="sm" disabled={busy} onClick={() => sendTest(c)}>
                    {tx("Send test message")}
                  </Button>
                )}
                {c.enabled && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void run(() => remove({ data: { id: c.id, disable: true } }))}
                  >
                    {tx("Disable")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </SettingsCard>
      {saved.dead.length > 0 && (
        <SettingsCard layout="stack" title={"Failed deliveries (stopped after 5 attempts)"}>
          <ul className="divide-y divide-border text-sm">
            {saved.dead.map((d) => (
              <li
                key={`${d.queueId}-${d.channel}`}
                className="flex flex-wrap items-center justify-between gap-2 py-1.5"
              >
                <span>
                  #{d.queueId} · {d.channel} · {d.error || "error"}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void run(() => retry({ data: { queueId: d.queueId } }))}
                >
                  {tx("Retry")}
                </Button>
              </li>
            ))}
          </ul>
        </SettingsCard>
      )}
      <SettingsCard title={draft.id ? tx("Edit channel") : tx("Add channel")}>
        <form
          className="divide-y divide-border"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const result = await save({
                data: {
                  ...draft,
                  ...(draft.kind === "teams" ? { url: "" } : {}),
                },
              });
              if (draft.kind === "teams") {
                if (!result.ok) toast.error(tx("Unable to update channels. Please try again."));
                else {
                  toast.success(tx("Saved. Send a test message to turn the channel on."));
                  setDraft(blank());
                }
                return;
              }
              if (!result.ok) {
                toast.error(`Test failed (${result.error}); channel not saved.`);
                return;
              }
              toast.success(tx("Tested and saved."));
              setDraft(blank());
            });
          }}
        >
          <SettingRow label={tx("Channel name")} htmlFor="wh-name" wide>
            <input
              id="wh-name"
              required
              maxLength={100}
              className={control}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </SettingRow>
          <SettingRow label={tx("Service")} htmlFor="wh-kind" wide>
            <select
              id="wh-kind"
              className={control}
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value as WebhookKind })}
            >
              <option value="slack">{tx("Slack")}</option>
              <option value="teams">{tx("Microsoft Teams")}</option>
            </select>
          </SettingRow>
          {draft.kind === "teams" ? (
            <SettingRow
              label={tx("Secret name")}
              hint={tx(
                "The Teams address is kept only as a server secret with this name — never in the database or this page.",
              )}
              htmlFor="wh-secret"
              wide
            >
              <input
                id="wh-secret"
                dir="ltr"
                required
                autoComplete="off"
                pattern="TEAMS_WEBHOOK_URL(_[A-Z0-9]{1,20})?"
                aria-invalid={!isValidSecretName(draft.urlSecret)}
                className={control}
                value={draft.urlSecret}
                onChange={(e) => setDraft({ ...draft, urlSecret: e.target.value.toUpperCase() })}
              />
              <div className="mt-2 space-y-1 rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">{tx("How to get the Teams address")}</p>
                <ol className="list-decimal space-y-0.5 ps-4">
                  <li>
                    {tx(
                      "In Teams, open the channel → ⋯ → Workflows → “Post to a channel when a webhook request is received”.",
                    )}
                  </li>
                  <li>{tx("Finish the wizard and copy the address it shows.")}</li>
                  <li>
                    {tx(
                      "Ask the project owner to save it as the secret {name} in Project Settings → Secrets.",
                      { name: draft.urlSecret || TEAMS_SECRET_DEFAULT },
                    )}
                  </li>
                  <li>{tx("Save this channel, then press “Send test message”.")}</li>
                </ol>
                {saved.defaultSecretConfigured === false && (
                  <p>{tx("The secret {name} is not set yet.", { name: TEAMS_SECRET_DEFAULT })}</p>
                )}
              </div>
            </SettingRow>
          ) : (
            <SettingRow
              label={tx("Webhook URL")}
              hint={draft.id ? "Leave URL blank to test and keep the saved URL." : undefined}
              htmlFor="wh-url"
              wide
            >
              <input
                id="wh-url"
                type="url"
                dir="ltr"
                autoComplete="off"
                required={!draft.id}
                className={control}
                value={draft.url}
                onChange={(e) => setDraft({ ...draft, url: e.target.value })}
              />
            </SettingRow>
          )}
          <SettingRow label={tx("Events")} hint={tx("What this channel is told about.")} wide>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="sr-only">{tx("Events")}</legend>
              {webhookEvents.map((event) => (
                <label key={event} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.events.includes(event)}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        events: e.target.checked
                          ? [...draft.events, event]
                          : draft.events.filter((v) => v !== event),
                      })
                    }
                  />
                  {tl(labels[event])}
                </label>
              ))}
            </fieldset>
          </SettingRow>
          <SettingRow label={tx("Enabled")} htmlFor="wh-enabled">
            <input
              id="wh-enabled"
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            />
          </SettingRow>
          <SettingsActions>
            {draft.id && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setDraft(blank())}
              >
                {tx("Cancel")}
              </Button>
            )}
            <Button
              disabled={
                busy ||
                !draft.events.length ||
                (draft.kind === "teams" && !isValidSecretName(draft.urlSecret))
              }
              type="submit"
            >
              {busy ? tx("Working…") : draft.kind === "teams" ? tx("Save") : tx("Test & save")}
            </Button>
          </SettingsActions>
        </form>
      </SettingsCard>
      {saved.channels.length > 0 && (
        <DangerZone
          description={tx("Deleting a channel stops all future notifications through it.")}
        >
          <ul className="divide-y divide-border">
            {saved.channels.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>{c.name}</span>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => void deleteChannel(c)}
                >
                  {tx("Delete")}
                </Button>
              </li>
            ))}
          </ul>
        </DangerZone>
      )}
    </div>
  );
}
