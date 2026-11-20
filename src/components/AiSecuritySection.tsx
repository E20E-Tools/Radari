import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, Unlock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { aiSuspensionState, type AiSuspension } from "@/lib/ai-block-history";
import { useServerFn } from "@tanstack/react-start";
import { listStaff } from "@/lib/staff.functions";
import { SettingRow, SettingsCard } from "@/components/manage/settings-ui";

type Block = { user_id: string; blocked_until: string; reason: string };
type Event = { id: string; user_id: string; code: string; occurred_at: string };

export function AiSecuritySection() {
  const { tx } = useI18n();
  const listAccounts = useServerFn(listStaff);
  const [accounts, setAccounts] = useState<Record<string, string>>({});
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [history, setHistory] = useState<AiSuspension[]>([]);
  const [historyLimit, setHistoryLimit] = useState(50);
  const [releasing, setReleasing] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const labels: Record<string, string> = {
    off_topic: "Outside radar scope — automated decision",
    unsafe_request: "Unsafe request — automated decision",
    rate_limited: "Request rate exceeded",
    busy: "Repeated concurrent requests",
    account_required: "Ineligible account",
  };
  const load = useCallback(async () => {
    setLoading(true);
    const [b, e, h] = await Promise.all([
      supabase
        .from("ai_account_blocks")
        .select("user_id, blocked_until, reason")
        .gt("blocked_until", new Date().toISOString())
        .order("blocked_until", { ascending: false })
        .limit(50),
      supabase
        .from("ai_security_events")
        .select("id, user_id, code, occurred_at")
        .order("occurred_at", { ascending: false })
        .limit(30),
      supabase
        .from("ai_block_history")
        .select("id, user_id, reason, blocked_at, expires_at, released_at")
        .order("blocked_at", { ascending: false })
        .limit(historyLimit),
    ]);
    setFailed(Boolean(b.error || e.error || h.error));
    if (!b.error && !e.error && !h.error) {
      setBlocks(b.data ?? []);
      setEvents(e.data ?? []);
      setHistory(h.data ?? []);
    }
    setLoading(false);
  }, [historyLimit]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    let cancelled = false;
    async function resolveAccounts() {
      const names: Record<string, string> = {};
      let page = 1;
      let total = 0;
      do {
        const result = await listAccounts({ data: { page, pageSize: 100 } });
        total = result.total;
        for (const account of result.users) names[account.userId] = account.email;
        page += 1;
      } while (!cancelled && (page - 1) * 100 < total);
      if (!cancelled) setAccounts(names);
    }
    void resolveAccounts().catch(() => {
      /* Keep UUID fallback when an account cannot be resolved. */
    });
    return () => {
      cancelled = true;
    };
  }, [listAccounts]);
  const release = async (userId: string) => {
    if (releasing) return;
    setReleasing(userId);
    setLoading(true);
    const { error } = await supabase.rpc("ai_release_block", { _user: userId });
    if (error) toast.error(tx("Could not release the block."));
    else toast.success(tx("AI block released."));
    await load();
    setReleasing(null);
  };
  const date = (value: string) =>
    new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Riyadh" });
  return (
    <div className="space-y-4">
      <SettingsCard
        layout="stack"
        icon={ShieldCheck}
        title={tx("Assistant protection")}
        description={tx(
          "Active temporary AI account blocks; release one early if it was a false positive.",
        )}
        actions={
          <Button
            variant="outline"
            size="icon-sm"
            disabled={loading}
            onClick={() => void load()}
            aria-label={tx("Refresh monitoring")}
            title={tx("Refresh")}
          >
            <RefreshCw className="size-4" />
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">
          {
            "5 scope/unsafe violations in 10 minutes, or 10 rate/concurrency denials in one minute, pause AI for 15 minutes only; false positives are possible. Times are in Riyadh; security events do not store questions."
          }
        </p>
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {tx("Monitoring could not be loaded.")}
          </p>
        )}
        <div className="divide-y divide-border">
          {!blocks.length && !failed && (
            <p className="text-sm text-muted-foreground">
              {tx("No accounts are currently blocked from AI.")}
            </p>
          )}
          {blocks.map((b) => (
            <SettingRow
              key={b.user_id}
              label={
                <span dir="ltr" className="break-all">
                  {accounts[b.user_id] ?? b.user_id}
                </span>
              }
              hint={tx("{v} · Ends: {v2}", {
                v: labels[b.reason] ?? b.reason,
                v2: date(b.blocked_until),
              })}
            >
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => void release(b.user_id)}
              >
                <Unlock className="size-4" />
                {releasing === b.user_id ? tx("Releasing…") : tx("Release block")}
              </Button>
            </SettingRow>
          ))}
        </div>
      </SettingsCard>
      <SettingsCard
        layout="stack"
        title={tx("Account AI suspension history")}
        description={tx(
          "Account, suspension reason, start time and release status, in Riyadh time.",
        )}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                {["Account", "Reason", "Suspended at (Riyadh)", "Expires at", "Status"].map(
                  (label) => (
                    <th key={label} className="px-3 py-2 text-start font-medium">
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {history.map((row) => {
                const state = aiSuspensionState(row);
                return (
                  <tr key={row.id}>
                    <td dir="ltr" className="max-w-48 break-all px-3 py-3 text-xs">
                      {accounts[row.user_id] ?? row.user_id}
                      {accounts[row.user_id] && (
                        <span className="block text-muted-foreground">{row.user_id}</span>
                      )}
                    </td>
                    <td className="px-3 py-3">{labels[row.reason] ?? row.reason}</td>
                    <td className="whitespace-nowrap px-3 py-3">{date(row.blocked_at)}</td>
                    <td className="whitespace-nowrap px-3 py-3">{date(row.expires_at)}</td>
                    <td className="px-3 py-3">
                      {state === "released"
                        ? tx("Released by admin")
                        : state === "active"
                          ? tx("Blocked")
                          : tx("Expired")}
                      {row.released_at && (
                        <span className="block text-xs text-muted-foreground">
                          {date(row.released_at)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!history.length && !failed && (
          <p className="text-sm text-muted-foreground">
            {loading ? tx("Loading history…") : tx("No suspensions recorded.")}
          </p>
        )}
        {history.length >= historyLimit && (
          <Button
            variant="outline"
            disabled={loading}
            onClick={() => setHistoryLimit((limit) => limit + 50)}
          >
            {tx("Load more")}
          </Button>
        )}
      </SettingsCard>
      <SettingsCard layout="stack" title={tx("Recent rejected attempts")}>
        {!events.length && !failed && (
          <p className="text-sm text-muted-foreground">{tx("No rejected attempts recorded.")}</p>
        )}
        <ul className="divide-y divide-border">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap gap-x-4 gap-y-1 py-3 text-sm">
              <span className="text-muted-foreground">{date(e.occurred_at)}</span>
              <span>{labels[e.code] ?? e.code}</span>
              <span dir="ltr" className="break-all text-xs text-muted-foreground">
                {e.user_id}
              </span>
            </li>
          ))}
        </ul>
      </SettingsCard>
    </div>
  );
}
