import { FeatureGate, FeatureOffNote } from "@/lib/feature-provider";
import { GitSyncModeSetting } from "@/components/GovernancePanel";
import { safeUrl } from "@/lib/item-guidance";
import { WeeklyDigestCard } from "./WeeklyDigest";
import { EmbedWidget } from "./EmbedWidget";
import { useEffect, useRef, useState } from "react";
import { useDraftGuard } from "@/components/manage/unsaved-context";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { Button } from "@/components/ui/button";
import { TeamWebhooksSection } from "@/components/TeamWebhooksSection";
import { ApiKeysSection } from "@/components/ApiKeysSection";
import { ChatBotCard, TicketingCard } from "@/components/TicketingCard";
import { siteUrl } from "@/lib/site-url";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CONNECTORS, validateExternalRef, type ConnectorDef } from "@/lib/integrations";
import { adrSourceInfo } from "@/lib/adr.functions";
import { connectorSecretStatus, saveConnector, testConnector } from "@/lib/integrations.functions";
import {
  AdvancedSettings,
  SettingRow,
  SettingsActions,
  SettingsCard,
  SettingsToolbar,
  settingsInput,
} from "@/components/manage/settings-ui";
import { Switch } from "@/components/ui/switch";
import { formatDateTime } from "@/lib/format-date";

interface Row {
  key: string;
  enabled: boolean;
  config: Record<string, string>;
  sync_approved: boolean;
  status: string;
  last_test_at: string | null;
  last_sync_at: string | null;
  last_error: string | null;
}
interface Ref {
  id: string;
  item_id: string;
  provider: string;
  kind: string;
  url: string;
  title: string;
  status: string;
}
const control =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";

/** Settings → Integration Center (the only place it lives). Tabs follow the URL. */
const ALL_TABS = ["notify", "dev", "directory", "api", "refs"] as const;
export type IntegrationTab = (typeof ALL_TABS)[number];

export function IntegrationCenter({
  tab,
  onTab,
  only = [...ALL_TABS],
}: {
  tab?: string | undefined;
  onTab?: ((tab: string) => void) | undefined;
  /** Tabs this placement shows (Settings splits notifications from the other integrations). */
  only?: IntegrationTab[];
}) {
  const { isAdmin } = useAuth();
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [secrets, setSecrets] = useState<Record<string, boolean>>({});
  const [refs, setRefs] = useState<Ref[]>([]);
  const getSecrets = useServerFn(connectorSecretStatus);
  const load = async () => {
    const { data } = await supabase
      .from("integration_connectors")
      .select("key,enabled,config,sync_approved,status,last_test_at,last_sync_at,last_error");
    setRows(Object.fromEntries((data ?? []).map((r) => [r.key, r as unknown as Row])));
    const r = await supabase
      .from("external_references")
      .select("id,item_id,provider,kind,url,title,status")
      .order("created_at", { ascending: false })
      .limit(200);
    setRefs((r.data ?? []) as Ref[]);
    try {
      setSecrets(await getSecrets());
    } catch {
      /* not admin */
    }
  };
  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  const review = async (id: string, status: "approved" | "rejected") => {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("external_references")
      .update({ status, approved_by: u.user?.id ?? null })
      .eq("id", id);
    if (error) toast.error(error.message);
    else void load();
  };
  if (!isAdmin) return null;
  return (
    <div className="space-y-6">
      <IntegrationCenterBody
        tab={only.includes(tab as IntegrationTab) ? (tab as string) : only[0]!}
        onTab={onTab}
        only={only}
        rows={rows}
        secrets={secrets}
        refs={refs}
        load={load}
        review={review}
      />
    </div>
  );
}

function IntegrationCenterBody({
  tab,
  onTab,
  only,
  rows,
  secrets,
  refs,
  load,
  review,
}: {
  tab: string;
  onTab?: ((tab: string) => void) | undefined;
  only: IntegrationTab[];
  rows: Record<string, Row>;
  secrets: Record<string, boolean>;
  refs: Ref[];
  load: () => Promise<void>;
  review: (id: string, status: "approved" | "rejected") => Promise<void>;
}) {
  const { tx } = useI18n();
  const pick = (keys: string[]) => CONNECTORS.filter((c) => keys.includes(c.key));
  const grid = (defs: ConnectorDef[]) => (
    <div className="grid gap-4 md:grid-cols-2">
      {defs.map((c) => (
        <ConnectorCard
          key={c.key}
          def={c}
          row={rows[c.key]}
          hasSecrets={secrets[c.key] === true}
          onChange={load}
        />
      ))}
    </div>
  );
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {
          "Nothing connects until its credentials are added as server secrets and a test passes. Synced metadata never changes rings or sections."
        }
      </p>
      <Tabs value={tab} onValueChange={(v) => onTab?.(v)}>
        {only.length > 1 && (
          <TabsList
            aria-label={tx("Integration types")}
            className="settings-tabs flex h-auto flex-wrap"
          >
            {only.includes("notify") && (
              <TabsTrigger value="notify">{tx("Notifications")}</TabsTrigger>
            )}
            {only.includes("dev") && (
              <TabsTrigger value="dev">{tx("Code & work tracking")}</TabsTrigger>
            )}
            {only.includes("directory") && (
              <TabsTrigger value="directory">{tx("Directory")}</TabsTrigger>
            )}
            {only.includes("api") && <TabsTrigger value="api">{tx("API & Git sync")}</TabsTrigger>}
            {only.includes("refs") && (
              <TabsTrigger value="refs">{tx("External references")}</TabsTrigger>
            )}
          </TabsList>
        )}
        <TabsContent value="directory" className="space-y-6">
          <div className="space-y-4">
            <GroupHeader
              title={tx("Directory connector")}
              desc={"Optional Microsoft Entra ID link used to recognise company users and groups."}
            />
            {grid(pick(["entra"]))}
          </div>
        </TabsContent>
        <TabsContent value="notify" className="space-y-6">
          <FeatureGate
            feature="webhooks"
            fallback={
              <FeatureOffNote
                name="Webhooks"
                why="Team channels and outgoing webhooks for radar changes are not sent."
              />
            }
          >
            <TeamWebhooksSection />
          </FeatureGate>
          <FeatureGate feature="weekly_digest">
            <WeeklyDigestCard />
          </FeatureGate>
          <FeatureGate feature="embed">
            <EmbedWidget />
          </FeatureGate>
          <FeatureGate feature="chat_bot">
            <ChatBotCard site={siteUrl()} />
          </FeatureGate>
          <div className="space-y-4">
            <GroupHeader
              title={tx("Chat platforms")}
              desc={
                "Microsoft Teams and Slack delivery connectors behind the channels listed above."
              }
            />
            {grid(pick(["teams", "slack"]))}
          </div>
        </TabsContent>
        <TabsContent value="dev" className="space-y-6">
          <div className="space-y-4">
            <GroupHeader
              title={tx("Code and work tracking")}
              desc={"Repositories, tickets and catalogs that radar entries can point to."}
            />
            {grid(pick(["github", "gitlab", "jira", "azure_devops", "backstage"]))}
          </div>
          <FeatureGate feature="ticketing">
            <TicketingCard />
          </FeatureGate>
          <FeatureGate feature="adr_viewer">
            <AdrSourcesCard />
          </FeatureGate>
        </TabsContent>
        <TabsContent value="api" className="space-y-6">
          <FeatureGate
            feature="api_keys"
            fallback={
              <FeatureOffNote
                name="API keys"
                why="Other systems cannot read the radar through the API until this is on."
              />
            }
          >
            <ApiKeysSection />
          </FeatureGate>
          <FeatureGate
            feature="git_sync"
            fallback={
              <FeatureOffNote
                name="Git sync"
                why="Radar changes are not mirrored to a Git repository."
              />
            }
          >
            <GitSyncModeSetting />
          </FeatureGate>
        </TabsContent>
        <TabsContent value="refs" className="space-y-6">
          <RefsSection refs={refs} onReview={review} onAdded={load} />
        </TabsContent>
      </Tabs>
    </>
  );
}

/** Consistent heading plus a one-line description above each group of integrations. */
function GroupHeader({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="space-y-1 border-b border-border pb-2">
      <h2 className="font-display text-lg font-semibold text-foreground">{title}</h2>
      <p className="text-sm text-muted-foreground">{desc}</p>
    </div>
  );
}

function ConnectorCard({
  def,
  row,
  hasSecrets,
  onChange,
}: {
  def: ConnectorDef;
  row: Row | undefined;
  hasSecrets: boolean;
  onChange: () => Promise<void>;
}) {
  const { tl, tx } = useI18n();
  const [cfg, setCfg] = useState<Record<string, string>>(row?.config ?? {});
  const [syncOk, setSyncOk] = useState(row?.sync_approved ?? false);
  const connectorDirtyRef = useRef(false);
  const connectorDirty =
    JSON.stringify(cfg) !== JSON.stringify(row?.config ?? {}) ||
    syncOk !== (row?.sync_approved ?? false);
  const resetConnector = () => {
    setCfg(row?.config ?? {});
    setSyncOk(row?.sync_approved ?? false);
  };
  // Refresh from the server only while this card has no unsaved edits.
  useEffect(() => {
    if (!connectorDirtyRef.current) resetConnector();
  }, [row]); // eslint-disable-line react-hooks/exhaustive-deps
  connectorDirtyRef.current = connectorDirty;
  useDraftGuard(`connector-${def.key}`, connectorDirty, resetConnector);
  const save = useServerFn(saveConnector);
  const test = useServerFn(testConnector);
  const status = row?.status ?? "not_configured";
  const badge: Record<string, string> = {
    not_configured: "Not configured",
    configured: "Credentials present, not verified",
    ok: "Connected",
    error: tx("Error"),
  };
  return (
    <SettingsCard
      title={def.name}
      actions={
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-xs ${status === "ok" ? "border-primary text-primary" : status === "error" ? "border-destructive text-destructive" : "border-border text-muted-foreground"}`}
        >
          {badge[status]}
        </span>
      }
    >
      {def.fields.map((f) => (
        <SettingRow key={f.key} label={tl(f.label)} htmlFor={`conn-${def.key}-${f.key}`} wide>
          <input
            id={`conn-${def.key}-${f.key}`}
            className={settingsInput}
            value={cfg[f.key] ?? ""}
            placeholder={tl(f.placeholder)}
            onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })}
          />
        </SettingRow>
      ))}
      <SettingRow
        label={tx("Admin approves syncing external metadata")}
        htmlFor={`conn-${def.key}-sync`}
        hint={
          <>
            {tx("Server secrets:")}{" "}
            {def.secrets.map((s) => (
              <code key={s} className="me-1">
                {s}
              </code>
            ))}{" "}
            — {hasSecrets ? "present" : "missing"}
          </>
        }
      >
        <Switch
          id={`conn-${def.key}-sync`}
          checked={syncOk}
          disabled={!hasSecrets}
          onCheckedChange={setSyncOk}
        />
      </SettingRow>
      <div className="pt-3">
        <AdvancedSettings label={tx("Setup steps & status")}>
          <p className="text-xs text-muted-foreground">
            {tx("Least-privilege scopes: {v}", { v: def.scopes.join(", ") })}
          </p>
          <ol className="ms-4 mt-2 list-decimal space-y-1 text-xs">
            {def.setup.map(([e], i) => (
              <li key={i}>{e}</li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-muted-foreground">
            {tx("Last test: {v} ·", {
              v: row?.last_test_at ? formatDateTime(row.last_test_at) : "—",
            })}{" "}
            {tx("Last sync: {v}", {
              v: row?.last_sync_at ? formatDateTime(row.last_sync_at) : "—",
            })}
            {row?.last_error ? ` · ${row.last_error}` : ""}
          </p>
        </AdvancedSettings>
      </div>
      <SettingsActions>
        <Button
          size="sm"
          onClick={async () => {
            try {
              await save({
                data: { key: def.key, enabled: hasSecrets, syncApproved: syncOk, config: cfg },
              });
              toast.success(tx("Saved"));
              await onChange();
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
        >
          {tx("Save")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              const r = await test({ data: { key: def.key } });
              toast(
                r.status === "not_configured"
                  ? "Not configured: add the server secrets first."
                  : `${r.status}: ${r.message}`,
              );
              await onChange();
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
        >
          {tx("Test connection")}
        </Button>
      </SettingsActions>
    </SettingsCard>
  );
}

function RefsSection({
  refs,
  onReview,
  onAdded,
}: {
  refs: Ref[];
  onReview: (id: string, s: "approved" | "rejected") => Promise<void>;
  onAdded: () => Promise<void>;
}) {
  const { tl, tx } = useI18n();
  const { items } = useRadarStore();
  const [f, setF] = useState({
    item_id: "",
    provider: "github",
    kind: "repository",
    url: "",
    title: "",
  });
  const add = async () => {
    const err = validateExternalRef(f);
    if (err) {
      toast.error(err);
      return;
    }
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("external_references")
      .insert({ ...f, created_by: u.user?.id ?? null });
    if (error) toast.error(error.message);
    else {
      setF({ ...f, url: "", title: "" });
      await onAdded();
    }
  };
  const name = (id: string) => items.find((i) => i.id === id)?.name ?? id;
  return (
    <SettingsCard
      layout="stack"
      title={tx("External references")}
      description={tx(
        "Repository, ticket and catalog links attached to technologies. New links stay pending until an admin approves them.",
      )}
    >
      <SettingsToolbar label={tx("Add a reference")}>
        <select
          className={control}
          value={f.item_id}
          onChange={(e) => setF({ ...f, item_id: e.target.value })}
          aria-label={tx("Technology")}
        >
          <option value="">{tx("Technology…")}</option>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </select>
        <select
          className={control}
          value={f.provider}
          onChange={(e) => setF({ ...f, provider: e.target.value })}
          aria-label={tx("Provider")}
        >
          {["github", "gitlab", "jira", "azure_devops", "backstage", "entra", "other"].map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          className={control}
          value={f.kind}
          onChange={(e) => setF({ ...f, kind: e.target.value })}
          aria-label={tx("Type")}
        >
          {["repository", "ticket", "catalog", "group", "link"].map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input
          className={control}
          placeholder="https://…"
          value={f.url}
          onChange={(e) => setF({ ...f, url: e.target.value })}
          aria-label="URL"
        />
        <Button onClick={() => void add()}>{tx("Add")}</Button>
      </SettingsToolbar>
      <ul className="divide-y divide-border text-sm">
        {refs.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              {name(r.item_id)} · {r.provider}/{r.kind} ·{" "}
              <a
                href={safeUrl(r.url) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                {tl(r.title) || r.url}
              </a>
            </span>
            <span className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{r.status}</span>
              {r.status === "pending" && (
                <>
                  <Button size="sm" onClick={() => void onReview(r.id, "approved")}>
                    {tx("Approve")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void onReview(r.id, "rejected")}
                  >
                    {tx("Reject")}
                  </Button>
                </>
              )}
            </span>
          </li>
        ))}
        {!refs.length && (
          <li className="py-2 text-muted-foreground">{tx("No external references yet.")}</li>
        )}
      </ul>
    </SettingsCard>
  );
}

/** Read-only view of the repositories the ADR reader may fetch from (set in server environment). */
function AdrSourcesCard() {
  const { tx } = useI18n();
  const info = useServerFn(adrSourceInfo);
  const [d, setD] = useState<{ repos: string[]; token: boolean } | null>(null);
  useEffect(() => {
    info()
      .then(setD)
      .catch(() => setD(null));
  }, [info]);
  if (!d) return null;
  return (
    <SettingsCard layout="stack" title={tx("Allowed ADR repositories")}>
      {d.repos.length ? (
        <ul className="list-inside list-disc text-sm text-foreground" dir="ltr">
          {d.repos.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {tx("No list set: only public files are read and the GitHub token is never sent.")}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {tx(
          "GitHub token: {v}. Use a fine-grained token with read-only Contents access to these repositories only.",
          { v: d.token ? "set" : "not set" },
        )}
      </p>
    </SettingsCard>
  );
}
