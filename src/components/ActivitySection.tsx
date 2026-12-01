import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { safeCsvCell } from "@/lib/item-field-rules";
import { Button } from "@/components/ui/button";
import { activityChanges, activityLabel, activityTarget } from "@/lib/activity-labels";
import { formatDateTime } from "@/lib/format-date";

interface Row {
  id: string;
  email: string | null;
  action: string;
  target: string | null;
  details: string | null;
  created_at: string;
  source: string;
  outcome: string;
  trusted: boolean;
  tx_id: number | null;
}
interface AuthRow {
  created_at: string;
  email: string | null;
  action: string;
  source: string;
}

export function ActivitySection() {
  const { tx, tl } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState("all");
  const [auth, setAuth] = useState<AuthRow[]>([]);
  useEffect(() => {
    supabase
      .rpc("admin_auth_events", { _limit: 50 })
      .then(({ data }) => setAuth((data ?? []) as AuthRow[]));
  }, []);
  const exportCsv = async () => {
    await supabase.rpc("audit_log_export", { _rows: shown.length });
    const cell = safeCsvCell;
    const head = [
      "time",
      "actor",
      "action",
      "target",
      "details",
      "source",
      "outcome",
      "trusted",
      "correlation",
    ];
    const csv = [
      head.join(","),
      ...shown.map((r) =>
        [
          r.created_at,
          r.email,
          r.action,
          r.target,
          r.details,
          r.source,
          r.outcome,
          r.trusted,
          r.tx_id,
        ]
          .map(cell)
          .join(","),
      ),
    ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "audit-log.csv";
    a.click();
  };

  useEffect(() => {
    supabase
      .from("admin_activity")
      .select("id, email, action, target, details, created_at, source, outcome, trusted, tx_id")
      .order("created_at", { ascending: false })
      .limit(300)
      .then(({ data }) => setRows((data ?? []) as Row[]));
  }, []);

  const [q, setQ] = useState("");
  const shown = rows.filter((r) => {
    const a = r.action;
    const area =
      filter === "all"
        ? true
        : filter === "sign_in"
          ? a === "sign_in"
          : filter === "items"
            ? a.startsWith("radar_items")
            : filter === "moves"
              ? a === "radar_items.ring_move"
              : filter === "people"
                ? /role|user|account|member|group|perm|credential|mfa|sso|guest/i.test(a)
                : filter === "workflow"
                  ? /request|gov|committee|decision/i.test(a)
                  : filter === "system"
                    ? /feature|email_topic|integration|webhook|api_key|ai_|git_sync|backup|restore|import/i.test(
                        a,
                      )
                    : a.startsWith("radar_config");
    const text = q.trim().toLowerCase();
    return (
      area &&
      (!text ||
        [r.email, r.action, activityLabel(r.action), r.target, r.details].some((v) =>
          (v ?? "").toLowerCase().includes(text),
        ))
    );
  });

  return (
    <section className="mt-8 rounded-xl border border-border bg-card/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold text-foreground">
          {tx("Admin activity log")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tx("Search who, what or target")}
            aria-label={tx("Search the activity log")}
            className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
          />
          <Button variant="outline" size="sm" onClick={exportCsv}>
            {tx("Download CSV")}
          </Button>
          <select
            value={filter}
            aria-label={tx("Filter activity log")}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground"
          >
            <option value="all">{tx("All")}</option>
            <option value="sign_in">{tx("Sign-ins")}</option>
            <option value="items">{tx("Technologies")}</option>
            <option value="moves">{tx("Ring moves")}</option>
            <option value="config">{tx("Radar settings")}</option>
            <option value="people">{tx("People & access")}</option>
            <option value="workflow">{tx("Requests & committee")}</option>
            <option value="system">{tx("Features, AI, email & integrations")}</option>
          </select>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {tx(
          "This log cannot be edited or deleted and is kept for 2 years. Browser sign-in rows are unverified; the trusted source is “Sign-ins from the account system” below.",
        )}
      </p>
      {shown.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{tx("No activity yet.")}</p>
      ) : (
        <div
          className="mt-4 overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          tabIndex={0}
          role="region"
          aria-label={tx("Admin activity log table")}
        >
          <table className="table-stack w-full text-sm">
            <thead className="text-start text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-start">{tx("Time")}</th>
                <th className="p-2 text-start">{tx("User")}</th>
                <th className="p-2 text-start">{tx("Action")}</th>
                <th className="p-2 text-start">{tx("Item")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-border text-foreground">
                  <td className="whitespace-nowrap p-2 text-muted-foreground">
                    {formatDateTime(r.created_at)}
                  </td>
                  <td className="p-2">{r.email ?? "—"}</td>
                  <td className="p-2">
                    {tl(activityLabel(r.action))}
                    {r.outcome !== "success" && (
                      <span className="ms-2 rounded bg-destructive/15 px-1 text-xs text-destructive">
                        {r.outcome === "denied" ? "denied" : "failed"}
                      </span>
                    )}
                  </td>
                  <td className="p-2">
                    <ActivityDetail target={r.target} details={r.details} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3 className="mt-6 text-sm font-semibold text-foreground">
        {tx("Sign-ins from the account system")}
      </h3>
      {auth.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{tx("No data.")}</p>
      ) : (
        <ul className="mt-2 space-y-1 text-sm text-foreground">
          {auth.map((a, i) => (
            <li key={i}>
              <span className="text-muted-foreground">{formatDateTime(a.created_at)}</span> ·{" "}
              {a.email ?? "—"} · {a.action === "last_sign_in" ? tx("last sign-in") : a.action}
            </li>
          ))}
        </ul>
      )}
      {auth[0]?.source === "auth_users" && (
        <p className="mt-1 text-xs text-muted-foreground">
          {tx("The account system only exposes each account's latest sign-in, not every sign-in.")}
        </p>
      )}
    </section>
  );
}

function ActivityDetail({ target, details }: { target: string | null; details: string | null }) {
  const { tx } = useI18n();
  const { summary, changes } = activityChanges(details);
  const name = activityTarget(target);
  return (
    <div className="min-w-0 max-w-xl">
      {name && <span className="font-medium">{name}</span>}
      {summary && <span className="ms-2 text-xs text-muted-foreground">{summary}</span>}
      {changes.length > 0 && (
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer text-primary">
            {tx("{n} fields changed — before → after", { n: changes.length })}
          </summary>
          <ul className="mt-1 space-y-0.5 text-muted-foreground">
            {changes.map((c) => {
              const k = c.indexOf(": ");
              return (
                <li key={c} className="break-words">
                  <span className="font-medium text-foreground">{c.slice(0, k)}</span>
                  {c.slice(k)}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
