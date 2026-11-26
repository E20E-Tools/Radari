import { useEffect, useId, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  SettingRow,
  SettingsActions,
  SettingsCard,
  settingsInput,
} from "@/components/manage/settings-ui";
import { formatDateTime } from "@/lib/format-date";
import {
  TICKET_EVENT_LABELS,
  TICKET_EVENTS,
  TICKET_SECRETS,
  type TicketEvent,
  type TicketProvider,
} from "@/lib/ticketing";
import {
  discardTicket,
  getTicketing,
  retryTicket,
  saveTicketing,
  testTicketing,
  type TicketConnectorView,
  type TicketQueueView,
} from "@/lib/ticketing.functions";

type Loaded = Awaited<ReturnType<typeof getTicketing>>;
const blank: TicketConnectorView = {
  enabled: false,
  provider: null,
  jira_site: null,
  jira_project: null,
  jira_issue_type: "Task",
  azdo_org: null,
  azdo_project: null,
  azdo_work_item_type: "Issue",
  events: [...TICKET_EVENTS],
  test_status: "untested",
  last_test_at: null,
  last_error: null,
  delivery_released: false,
};
const TEXT_FIELDS: Record<
  TicketProvider,
  { key: keyof TicketConnectorView; label: string; placeholder: string }[]
> = {
  jira: [
    { key: "jira_site", label: "Jira Cloud site", placeholder: "company.atlassian.net" },
    { key: "jira_project", label: "Project key", placeholder: "RAD" },
    { key: "jira_issue_type", label: "Issue type", placeholder: "Task" },
  ],
  azure_devops: [
    { key: "azdo_org", label: "Organization", placeholder: "my-org" },
    { key: "azdo_project", label: "Project", placeholder: "Platform" },
    { key: "azdo_work_item_type", label: "Work item type", placeholder: "Issue" },
  ],
};

/** Settings → Integration Center → Code & work tracking: tickets for committee decisions. */
export function TicketingCard() {
  const get = useServerFn(getTicketing);
  const save = useServerFn(saveTicketing);
  const test = useServerFn(testTicketing);
  const retry = useServerFn(retryTicket);
  const discard = useServerFn(discardTicket);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<TicketConnectorView>(blank);
  const [busy, setBusy] = useState(false);
  const ids = useId();

  const load = async () => {
    try {
      const r = await get();
      setLoaded(r);
      if (r.connector) setDraft({ ...blank, ...r.connector });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Ticket settings could not be loaded.");
    }
  };
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  if (!loaded) return null;
  if (!loaded.installed)
    return (
      <SettingsCard
        title="Tickets for committee decisions"
        description="Waiting for the database update to be approved and installed. Nothing is sent until then."
        layout="stack"
      >
        <p className="text-sm text-muted-foreground">See docs/TICKETING.md for the setup steps.</p>
      </SettingsCard>
    );

  const provider = draft.provider;
  const secretsOk = provider ? loaded.secrets[provider] : false;
  const saved = loaded.connector ?? blank;
  const toggleEvent = (e: TicketEvent, on: boolean) =>
    setDraft((d) => ({
      ...d,
      events: on ? [...new Set([...d.events, e])] : d.events.filter((x) => x !== e),
    }));
  const submit = (enabled: boolean) =>
    run(
      () =>
        save({
          data: {
            provider: draft.provider,
            jira_site: draft.jira_site,
            jira_project: draft.jira_project,
            jira_issue_type: draft.jira_issue_type,
            azdo_org: draft.azdo_org,
            azdo_project: draft.azdo_project,
            azdo_work_item_type: draft.azdo_work_item_type,
            events: draft.events,
            enabled,
          },
        }),
      "Ticket settings saved.",
    );

  return (
    <SettingsCard
      title="Tickets for committee decisions"
      description="Creates a Jira Cloud or Azure DevOps ticket with the decision, the technology and a link back when the committee decides or a technology moves to Hold."
    >
      <SettingRow label="Status" hint="Off by default. Needs server secrets and a passing test.">
        <p className="text-sm" role="status">
          {saved.enabled ? "On" : "Off"} · Test: {saved.test_status}
          {saved.last_test_at ? ` (${formatDateTime(saved.last_test_at)})` : ""}
          {saved.last_error ? ` · ${saved.last_error}` : ""}
          {saved.enabled && !saved.delivery_released
            ? " · Held: tickets queue but are not sent until the owner releases delivery"
            : ""}
        </p>
      </SettingRow>
      <SettingRow label="Tracker" htmlFor={`${ids}-provider`}>
        <select
          id={`${ids}-provider`}
          className={settingsInput}
          value={provider ?? ""}
          onChange={(e) =>
            setDraft((d) => ({ ...d, provider: (e.target.value || null) as TicketProvider | null }))
          }
        >
          <option value="">Not set</option>
          <option value="jira">Jira Cloud</option>
          <option value="azure_devops">Azure DevOps</option>
        </select>
      </SettingRow>
      {provider && (
        <SettingRow
          label="Server secrets"
          hint="Set by the owner in the hosting environment; values are never shown here."
        >
          <p className="text-sm">
            {TICKET_SECRETS[provider].join(", ")}: {secretsOk ? "present" : "missing"}
          </p>
        </SettingRow>
      )}
      {provider &&
        TEXT_FIELDS[provider].map((f) => (
          <SettingRow key={f.key} label={f.label} htmlFor={`${ids}-${f.key}`}>
            <input
              id={`${ids}-${f.key}`}
              className={settingsInput}
              placeholder={f.placeholder}
              value={(draft[f.key] as string | null) ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value || null }))}
            />
          </SettingRow>
        ))}
      <SettingRow label="Create tickets for">
        <div className="space-y-2">
          {TICKET_EVENTS.map((e) => (
            <label key={e} className="flex items-center gap-2 text-sm">
              <Switch
                checked={draft.events.includes(e)}
                onCheckedChange={(on) => toggleEvent(e, on)}
                aria-label={TICKET_EVENT_LABELS[e]}
              />
              {TICKET_EVENT_LABELS[e]}
            </label>
          ))}
        </div>
      </SettingRow>
      <SettingsActions>
        <Button variant="outline" disabled={busy} onClick={() => void submit(saved.enabled)}>
          Save settings
        </Button>
        <Button
          variant="outline"
          disabled={busy || !provider || !secretsOk}
          onClick={() =>
            void run(async () => {
              const r = await test();
              if (!r.ok) throw new Error(`Test failed: ${r.error}`);
            }, "Connection test passed.")
          }
        >
          Test connection
        </Button>
        <Button
          disabled={busy || (!saved.enabled && (saved.test_status !== "ok" || !secretsOk))}
          onClick={() => void submit(!saved.enabled)}
        >
          {saved.enabled ? "Turn off" : "Turn on"}
        </Button>
      </SettingsActions>
      {loaded.queue.length > 0 && (
        <SettingRow label="Recent tickets" wide>
          <ul className="space-y-1 text-sm">
            {loaded.queue.slice(0, 20).map((q: TicketQueueView) => (
              <li key={q.id} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{q.name}</span>
                <span className="text-muted-foreground">
                  {TICKET_EVENT_LABELS[q.event]} · {q.status}
                  {q.ticket_key ? ` · ${q.ticket_key}` : ""}
                  {q.ticket_status ? ` (${q.ticket_status})` : ""}
                  {q.last_error ? ` · ${q.last_error}` : ""}
                </span>
                {q.ticket_url && (
                  <a className="underline" href={q.ticket_url} target="_blank" rel="noreferrer">
                    Open ticket
                  </a>
                )}
                {(q.status === "dead" || q.status === "failed") && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void run(() => retry({ data: { id: q.id } }), "Queued again.")}
                  >
                    Retry
                  </Button>
                )}
                {["pending", "failed", "dead"].includes(q.status) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void run(() => discard({ data: { id: q.id } }), "Discarded.")}
                  >
                    Discard
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </SettingRow>
      )}
    </SettingsCard>
  );
}

/** Settings → Integration Center → Notifications: where the chat bot answers. */
export function ChatBotCard({ site }: { site: string }) {
  return (
    <SettingsCard
      title="Slack and Teams radar lookup"
      description="People type /radar kubernetes in Slack or @mention the Teams bot. Answers use public radar data only: ring, quadrant, guidance, alternative and a link."
      layout="stack"
    >
      <ul className="space-y-1 text-sm">
        <li>
          Slack slash command URL: <code>{site}/api/public/chat/slack</code> (secret
          SLACK_SIGNING_SECRET)
        </li>
        <li>
          Teams outgoing webhook URL: <code>{site}/api/public/chat/teams</code> (secret
          TEAMS_OUTGOING_WEBHOOK_SECRET)
        </li>
      </ul>
      <p className="text-sm text-muted-foreground">
        Requests without a valid platform signature are refused. Setup: docs/CHAT-BOT.md.
      </p>
    </SettingsCard>
  );
}
