import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Gauge } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SettingsCard, SettingsToolbar, settingsInput } from "@/components/manage/settings-ui";

type Row = { client_hash: string; endpoint: string; limited: number; last_seen: string };

/** Admin view of the most rate-limited (hashed, anonymous) sources in the last 24 hours. */
export function RateLimitSection() {
  const { tx } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const shown = (rows ?? []).filter((r) =>
    `${r.endpoint} ${r.client_hash}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  useEffect(() => {
    void supabase.rpc("api_rate_top").then(({ data, error }) => {
      // A failed read is not "no limits hit": show it as unavailable.
      if (error) setFailed(true);
      else setRows((data as Row[] | null) ?? []);
    });
  }, []);
  return (
    <SettingsCard
      layout="stack"
      icon={Gauge}
      title={tx("Public API rate limits")}
      description={
        <>
          {tx(
            "Most-limited sources on public endpoints in the last 24 hours (anonymous hashed fingerprints). Separate from AI quotas and spending protection.",
          )}
        </>
      }
    >
      {failed ? (
        <p className="text-sm text-destructive" role="alert">
          {tx("Rate-limit data could not be loaded. This is not a clean result; try again later.")}
        </p>
      ) : rows === null ? (
        <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tx("No limits hit.")}</p>
      ) : (
        <>
          <SettingsToolbar label={tx("Rate limit tools")}>
            <input
              aria-label={tx("Filter by endpoint or source")}
              placeholder={tx("Filter by endpoint or source")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className={`${settingsInput} sm:w-72`}
            />
          </SettingsToolbar>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="table-stack w-full text-sm">
              <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{tx("Source")}</th>
                  <th className="px-3 py-2 text-start font-medium">{tx("Endpoint")}</th>
                  <th className="px-3 py-2 text-start font-medium">{tx("Rejected")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((r) => (
                  <tr key={r.client_hash + r.endpoint}>
                    <td className="px-3 py-2 font-mono">{r.client_hash}…</td>
                    <td className="px-3 py-2">{r.endpoint}</td>
                    <td className="px-3 py-2">{r.limited}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </SettingsCard>
  );
}
