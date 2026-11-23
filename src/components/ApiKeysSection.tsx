import { useConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  DangerZone,
  SettingRow,
  SettingsActions,
  SettingsCard,
  SettingsToolbar,
  settingsInput,
} from "@/components/manage/settings-ui";
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  type ApiKeySummary,
} from "@/lib/api-keys.functions";
import { formatDateTime } from "@/lib/format-date";
export function ApiKeysSection() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const { tx } = useI18n();
  const [keys, setKeys] = useState<ApiKeySummary[]>([]);
  const [name, setName] = useState("");
  const [read, setRead] = useState(true);
  const [sync, setSync] = useState(false);
  const [expiry, setExpiry] = useState("");
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    listApiKeys()
      .then((rows) => {
        if (active) setKeys(rows);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      setKeys(await listApiKeys());
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const [filter, setFilter] = useState("");
  const shown = keys.filter((k) =>
    `${k.name} ${k.prefix}`.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const active = shown.filter((k) => !k.revoked_at);
  const revokeKey = async (key: ApiKeySummary) => {
    if (
      await confirm(
        tx(
          "Permanently revoke “{name}”? Reads or syncs using this key will stop working. Cancel keeps the key active.",
          { name: key.name },
        ),
      )
    )
      void run(async () => {
        await revokeApiKey({ data: { id: key.id } });
      });
  };
  const when = (v: string | null) => (v ? formatDateTime(v) : null);
  return (
    <div className="space-y-4 text-foreground" dir={"ltr"}>
      {confirmationDialog}
      {failed && (
        <p role="alert" className="text-destructive">
          {tx("Unable to complete the operation. Check your input and retry.")}
        </p>
      )}
      {plaintext && (
        <div className="space-y-2 rounded border border-border bg-muted p-3">
          <p>{tx("Copy this key now; it cannot be retrieved again.")}</p>
          <code dir="ltr" className="block break-all select-all">
            {plaintext}
          </code>
          <Button variant="outline" size="sm" type="button" onClick={() => setPlaintext(null)}>
            {tx("Dismiss")}
          </Button>
        </div>
      )}
      <SettingsCard
        title={tx("Create an API key")}
        description={tx("Keys are shown once only. Store them securely and never share them.")}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPlaintext(null);
            void run(async () => {
              const result = await createApiKey({
                data: {
                  name,
                  scopes: [...(read ? ["read"] : []), ...(sync ? ["sync"] : [])],
                  expires_at: expiry ? new Date(expiry).toISOString() : null,
                },
              });
              setPlaintext(result.key);
              setName("");
            });
          }}
          className="divide-y divide-border"
        >
          <SettingRow
            label={tx("Name")}
            hint={tx("Who or what will use this key.")}
            htmlFor="api-key-name"
            wide
          >
            <input
              id="api-key-name"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={settingsInput}
            />
          </SettingRow>
          <SettingRow
            label={tx("Expiry (optional)")}
            hint={tx("Leave empty for no expiry.")}
            htmlFor="api-key-expiry"
          >
            <input
              id="api-key-expiry"
              type="datetime-local"
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className={settingsInput}
            />
          </SettingRow>
          <SettingRow
            label={tx("Read")}
            hint={tx("Read public radar data.")}
            htmlFor="api-key-read"
          >
            <input
              id="api-key-read"
              type="checkbox"
              checked={read}
              onChange={(e) => setRead(e.target.checked)}
            />
          </SettingRow>
          <SettingRow
            label={tx("Sync")}
            hint={tx("Use the Git sync endpoint.")}
            htmlFor="api-key-sync"
          >
            <input
              id="api-key-sync"
              type="checkbox"
              checked={sync}
              onChange={(e) => setSync(e.target.checked)}
            />
          </SettingRow>
          <SettingsActions>
            <Button
              variant="default"
              size="default"
              disabled={busy || (!read && !sync)}
              type="submit"
            >
              {tx("Create key")}
            </Button>
          </SettingsActions>
        </form>
      </SettingsCard>
      <SettingsCard
        layout="stack"
        title={tx("API keys")}
        description={tx("Existing keys, newest first.")}
      >
        <SettingsToolbar label={tx("API key tools")}>
          <input
            aria-label={tx("Search keys")}
            placeholder={tx("Search keys")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className={`${settingsInput} sm:w-64`}
          />
        </SettingsToolbar>
        {!shown.length && <p className="text-sm text-muted-foreground">{tx("No API keys.")}</p>}
        <ul className="divide-y divide-border">
          {shown.map((key) => (
            <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <strong>{key.name}</strong> <code dir="ltr">{key.prefix}…</code>
                <p className="text-sm text-muted-foreground">
                  {tx("{v} · Expires: {v2} ·", {
                    v: key.scopes.join(", "),
                    v2: when(key.expires_at) ?? tx("Never"),
                  })}{" "}
                  {tx("Last used: {v}", { v: when(key.last_used_at) ?? "—" })}
                </p>
              </div>
              <span className="text-sm text-muted-foreground">
                {key.revoked_at ? tx("Revoked") : tx("Active")}
              </span>
            </li>
          ))}
        </ul>
      </SettingsCard>
      {active.length > 0 && (
        <DangerZone
          description={tx("Revoking is permanent: anything using the key stops working.")}
        >
          <ul className="divide-y divide-border">
            {active.map((key) => (
              <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  {key.name} <code dir="ltr">{key.prefix}…</code>
                </span>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  type="button"
                  onClick={() => void revokeKey(key)}
                >
                  {tx("Revoke")}
                </Button>
              </li>
            ))}
          </ul>
        </DangerZone>
      )}
    </div>
  );
}
