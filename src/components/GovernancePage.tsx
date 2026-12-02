import { PageHeading } from "@/components/PageHeading";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useServerFn } from "@tanstack/react-start";
import { aiKeyStatus } from "@/lib/ai-provider.functions";
import { Button } from "@/components/ui/button";
import { useFeatures } from "@/lib/feature-provider";
import { FEATURES, featureState } from "@/lib/features";
import {
  canPublish,
  opsSignals,
  securitySignals,
  type OpsHealth,
  type PrepublishIssue,
  type SecurityOverview,
  type Signal,
} from "@/lib/ops-governance";
import { SettingsCard } from "@/components/manage/settings-ui";
import { useUserLabel } from "@/hooks/useUserEmails";

const ACTION_LABEL: Record<string, string> = {
  role_update: "Role changed",
  role_insert: "Role granted",
  role_delete: "Role removed",
};
/** "viewer -> viewer" style details that record no real change. */
const isNoOp = (details: string | null) => {
  const m = details?.match(/^\s*([\w-]+)\s*(?:->|→)\s*([\w-]+)\s*$/);
  return Boolean(m && m[1] === m[2]);
};

interface ChangeRow {
  id: string;
  created_at: string;
  actor: string | null;
  email: string | null;
  action: string;
  target: string | null;
  details: string | null;
  verdict: string | null;
  reviewer_email: string | null;
  review_note: string | null;
}

const dot: Record<Signal, string> = {
  ok: "bg-primary",
  warn: "bg-accent-foreground",
  bad: "bg-destructive",
};

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return <SettingsCard title={title}>{children}</SettingsCard>;
}

function Line({ s, label, value }: { s: Signal; label: string; value: React.ReactNode }) {
  const status = {
    ok: "OK",
    warn: "Warning",
    bad: "Issue",
  }[s];
  return (
    <div
      data-setting-row=""
      className="flex items-start justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0"
    >
      <span className="flex items-center gap-2 text-muted-foreground">
        <span
          className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${dot[s]}`}
          role="img"
          aria-label={status}
        />
        {label}
      </span>
      <span className="text-end font-medium text-foreground">{value}</span>
    </div>
  );
}

export function GovernancePage({ embedded = false }: { embedded?: boolean }) {
  const { isAdmin, loading, user } = useAuth();
  const who = useUserLabel();
  const features = useFeatures();
  const { tx, tl } = useI18n();
  const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Riyadh" }) : "never";

  const [sec, setSec] = useState<SecurityOverview | null>(null);
  const [ops, setOps] = useState<OpsHealth | null>(null);
  const [issues, setIssues] = useState<PrepublishIssue[] | null>(null);
  const [changes, setChanges] = useState<ChangeRow[]>([]);
  const [filter, setFilter] = useState<"pending" | "reviewed" | "all">("pending");
  const [notes, setNotes] = useState<Record<string, string>>({});

  const loadAiKey = useServerFn(aiKeyStatus);
  const [aiKey, setAiKey] = useState<{ secretName: string | null; configured: boolean } | null>(
    null,
  );
  useEffect(() => {
    loadAiKey()
      .then(setAiKey)
      .catch(() => setAiKey(null));
  }, [loadAiKey]);

  const load = useCallback(async () => {
    const [a, b, c, d] = await Promise.all([
      supabase.rpc("security_compliance_overview"),
      supabase.rpc("operational_health"),
      supabase.rpc("radar_prepublish_check"),
      supabase.rpc("admin_change_queue", { _status: filter, _limit: 100 }),
    ]);
    const err = a.error ?? b.error ?? c.error ?? d.error;
    if (err) toast.error(err.message);
    setSec(a.data as unknown as SecurityOverview);
    setOps(b.data as unknown as OpsHealth);
    setIssues((c.data ?? []) as PrepublishIssue[]);
    setChanges((d.data ?? []) as ChangeRow[]);
  }, [filter]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (loading) return null;
  if (!isAdmin)
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center">
        <p>{tx("Admins only.")}</p>
        <Link to="/manage" className="text-primary underline">
          {tx("Back")}
        </Link>
      </div>
    );

  const review = async (id: string, verdict: "approved" | "flagged") => {
    const { error } = await supabase.rpc("admin_change_review", {
      _activity_id: id,
      _verdict: verdict,
      _note: notes[id] ?? "",
    });
    if (error) toast.error(error.message);
    else {
      toast.success(verdict === "approved" ? tx("Approved") : tx("Flagged"));
      void load();
    }
  };

  const ss = sec ? securitySignals(sec) : null;
  const os = ops ? opsSignals(ops) : null;
  const errors = issues?.filter((i) => i.level === "error") ?? [];
  const warnings = issues?.filter((i) => i.level === "warning") ?? [];

  return (
    <div
      dir={"ltr"}
      className={embedded ? "space-y-6" : "mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6"}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!embedded && <PageHeading level={1}>{tx("Governance center")}</PageHeading>}
          <p className="text-sm text-muted-foreground">
            {"Live checks read directly from the database. Nothing here changes the radar."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void load()}>
            {tx("Refresh")}
          </Button>
          {!embedded && (
            <Button asChild variant="ghost">
              <Link to="/manage">{tx("Back")}</Link>
            </Button>
          )}
        </div>
      </div>

      <SettingsCard layout="stack" title={tx("Disabled services")}>
        <ul className="flex flex-wrap gap-2 text-sm">
          {FEATURES.filter((f) => {
            const s = featureState(f.key, features.flags);
            return !s.enabled || s.audience !== "everyone";
          }).map((f) => (
            <li key={f.key} className="rounded border border-border px-2 py-1">
              {tl(f.nameEn)} ·{" "}
              {featureState(f.key, features.flags).enabled ? tx("Limited audience") : tx("Off")}
            </li>
          ))}
        </ul>
        <Button asChild variant="link" className="mt-2 px-0">
          <Link to="/manage" search={{ section: "health", tab: "features" }}>
            {tx("Manage service switches")}
          </Link>
        </Button>
      </SettingsCard>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title={tx("Security and compliance")}>
          {sec && ss ? (
            <>
              <Line
                s={ss.rls}
                label={tx("Tables without row security")}
                value={sec.tables_without_rls.length || "none"}
              />
              <Line
                s={ss.anonWrites}
                label={tx("Tables visitors can write")}
                value={sec.anon_writable_tables.length || "none"}
              />
              <Line
                s={ss.definer}
                label={"Privileged functions open to visitors"}
                value={sec.anon_executable_definer_functions}
              />
              <Line
                s={ss.leaks}
                label={tx("Internal links in public data")}
                value={sec.public_adr_leaks}
              />
              <Line
                s={ss.admins}
                label={tx("Active admins")}
                value={`${sec.admins_active} / ${sec.admins}`}
              />
              <Line
                s={ss.mfa}
                label={tx("Admins without two-step sign-in")}
                value={sec.admins_without_mfa}
              />
              <Line
                s="ok"
                label={tx("Editors / viewers / suspended")}
                value={`${sec.editors} / ${sec.viewers} / ${sec.suspended}`}
              />
              <Line
                s={aiKey?.configured ? "ok" : "warn"}
                label={tx("AI key (project secret)")}
                value={
                  aiKey?.secretName
                    ? `${aiKey.secretName}: ${aiKey.configured ? "present" : "missing"}`
                    : "no secret for the selected provider"
                }
              />
              <Line
                s="ok"
                label={tx("Approved-only publishing")}
                value={sec.approved_only ? "on" : "off"}
              />
              <Line
                s={ss.changes}
                label={tx("Sensitive changes awaiting review")}
                value={sec.unreviewed_sensitive_changes}
              />
            </>
          ) : (
            <p className="text-muted-foreground">{tx("Loading…")}</p>
          )}
        </Card>

        <Card title={tx("Operational health")}>
          {ops && os ? (
            <>
              <Line
                s={os.ai}
                label={tx("AI calls in 24h (ok / failed)")}
                value={`${ops.ai_ok_24h} / ${ops.ai_failed_24h}`}
              />
              {ops.ai_last_error && (
                <Line
                  s="ok"
                  label={tx("Last AI error")}
                  value={
                    <span className="break-all text-xs">
                      {fmt(ops.ai_last_error.at)} — {ops.ai_last_error.code}
                    </span>
                  }
                />
              )}
              <Line
                s={os.outbox}
                label={tx("Notifications pending / failing")}
                value={`${ops.outbox_pending} / ${ops.outbox_failing}`}
              />
              <Line
                s={os.monthly}
                label={tx("Last monthly AI review")}
                value={fmt(ops.last_monthly_review)}
              />
              <Line
                s={os.backup}
                label={tx("Last backup snapshot")}
                value={fmt(ops.last_snapshot)}
              />
              <Line s="ok" label={tx("Last published edition")} value={fmt(ops.last_edition)} />
              <Line
                s={os.pruning}
                label={tx("Oldest raw visitor event")}
                value={fmt(ops.oldest_raw_event)}
              />
              <Line
                s={os.publicSync}
                label={tx("Items / public items")}
                value={`${ops.items} / ${ops.public_items}`}
              />
              <Line s={os.reviews} label={tx("Overdue reviews")} value={ops.reviews_overdue} />
              <Line s="ok" label={tx("Database size")} value={`${ops.db_size_mb} MB`} />
            </>
          ) : (
            <p className="text-muted-foreground">{tx("Loading…")}</p>
          )}
        </Card>
      </div>

      <Card title={tx("Pre-publish validation")}>
        {issues === null ? (
          <p className="text-muted-foreground">{tx("Loading…")}</p>
        ) : (
          <>
            <p className={canPublish(issues) ? "text-primary" : "text-destructive"}>
              {canPublish(issues)
                ? "Ready to publish: no blocking problems."
                : `${errors.length} blocking problem(s) must be fixed before publishing.`}{" "}
              <span className="text-muted-foreground">{`${warnings.length} warning(s).`}</span>
            </p>
            <ul className="max-h-80 space-y-1 overflow-auto">
              {[...errors, ...warnings].map((i, n) => (
                <li key={`${i.code}-${i.item_id}-${n}`} className="flex gap-2">
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.level === "error" ? dot.bad : dot.warn}`}
                  />
                  <span>
                    {i.item_id && i.code !== "pending_request" ? (
                      <Link
                        to="/tech/$itemId"
                        params={{ itemId: i.item_id }}
                        className="font-medium text-primary underline"
                      >
                        {i.item_id}
                      </Link>
                    ) : null}{" "}
                    <span className="text-muted-foreground">{i.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <Card title={tx("Admin change review")}>
        <p className="text-muted-foreground">
          {
            "Sensitive admin changes (roles, AI, publishing, restore). A second admin must review each one; you cannot review your own."
          }
        </p>
        <div className="flex gap-1">
          {(["pending", "reviewed", "all"] as const).map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? "default" : "outline"}
              onClick={() => setFilter(f)}
            >
              {f === "pending" ? tx("Pending") : f === "reviewed" ? tx("Reviewed") : tx("All")}
            </Button>
          ))}
        </div>
        {changes.length === 0 && <p className="text-muted-foreground">{tx("Nothing here.")}</p>}
        <ul className="space-y-3">
          {changes.map((c) => {
            const mine = c.actor === user?.id;
            const noOp = isNoOp(c.details);
            return (
              <li key={c.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {ACTION_LABEL[c.action] ?? c.action}
                    {noOp && (
                      <span className="ms-2 rounded-full border border-border px-2 py-0.5 text-xs font-normal text-muted-foreground">
                        {"No effective change"}
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-muted-foreground">{fmt(c.created_at)}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {c.email ?? "system"} {c.target ? `· ${who(c.target)}` : ""}
                </p>
                {c.details && (
                  <p className="mt-1 break-all text-xs text-muted-foreground">{c.details}</p>
                )}
                {c.verdict ? (
                  <p
                    className={`mt-2 text-xs ${c.verdict === "flagged" ? "text-destructive" : "text-primary"}`}
                  >
                    {c.verdict === "flagged" ? tx("Flagged") : tx("Approved")} — {c.reviewer_email}
                    {c.review_note ? `: ${c.review_note}` : ""}
                  </p>
                ) : mine ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {"Your change — another admin must review it."}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
                      placeholder={tx("Note (required to flag)")}
                      aria-label={tx("Review note for {action}", {
                        action: ACTION_LABEL[c.action] ?? c.action,
                      })}
                      maxLength={500}
                      value={notes[c.id] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [c.id]: e.target.value }))}
                    />
                    <Button size="sm" onClick={() => void review(c.id, "approved")}>
                      {tx("Approve")}
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => void review(c.id, "flagged")}
                    >
                      {tx("Flag")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
