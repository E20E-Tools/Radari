import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useI18n } from "@/lib/i18n";
import { dataCleanup, type CleanupResult } from "@/lib/maintenance.functions";

const LABELS: Record<string, string> = {
  visitor_activity: "Visitor activity over 90 days",
  visitor_fingerprints: "Visitor records over 30 days",
  rate_limits: "Rate-limit records over 7 days",
  user_notifications: "Notifications over 180 days",
  notification_queue: "Sent notification queue over 90 days",
  ai_usage: "AI usage records over 12 months",
  assistant_logs: "Assistant logs over 90 days",
  tech_feedback: "Feedback over 12 months",
  unmet_searches: "Searches with no result over 90 days",
  radar_backups: "Snapshots beyond the newest 20",
};

function rows(r: CleanupResult): [string, number][] {
  const out: [string, number][] = [];
  for (const [k, v] of Object.entries(r.general))
    if (typeof v === "number") out.push([LABELS[k] ?? k.replace(/_/g, " "), v]);
  const sec = r.security_events["eligible"] ?? r.security_events["deleted"];
  if (typeof sec === "number") out.push(["Security events past their retention", sec]);
  const mon = ["checks", "dailyRows", "incidents", "errorGroups"].reduce(
    (n, k) => n + (typeof r.monitoring[k] === "number" ? (r.monitoring[k] as number) : 0),
    0,
  );
  out.push(["Old monitoring records", mon]);
  out.push(["Change log entries over 2 years", r.change_log_over_2_years]);
  return out;
}

/** Retention cleanup: preview first (deletes nothing), then a confirmed run. Admins only. */
export function DataCleanupCard() {
  const { tx } = useI18n();
  const run = useServerFn(dataCleanup);
  const [preview, setPreview] = useState<CleanupResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const total = preview ? rows(preview).reduce((n, [, v]) => n + v, 0) : 0;

  async function go(doRun: boolean) {
    setBusy(true);
    try {
      const r = await run({ data: { run: doRun } });
      if (doRun) {
        toast.success(
          tx("Cleanup finished. {n} old records removed.", {
            n: rows(r).reduce((n, [, v]) => n + v, 0),
          }),
        );
        setPreview(null);
      } else setPreview(r);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Cleanup failed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border bg-card p-4" aria-labelledby="cleanup-title">
      <h3 id="cleanup-title" className="font-semibold">
        {tx("Clean up old data")}
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {tx(
          "Removes records that are past their retention period. Technologies, requests, decisions and the newest 20 snapshots are never touched. Check what would be removed first.",
        )}
      </p>
      {preview && (
        <ul className="mt-3 space-y-1 text-sm">
          {rows(preview).map(([label, n]) => (
            <li key={label} className="flex justify-between gap-4">
              <span>{tx(label)}</span>
              <span className="tabular-nums text-muted-foreground">{n}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => go(false)}>
          {tx("Check what would be removed")}
        </Button>
        {preview && total > 0 && (
          <Button variant="destructive" size="sm" disabled={busy} onClick={() => setConfirm(true)}>
            <Trash2 className="mr-1 h-4 w-4" aria-hidden />
            {tx("Remove {n} old records", { n: total })}
          </Button>
        )}
        {preview && total === 0 && (
          <span className="self-center text-sm text-muted-foreground">
            {tx("Nothing to remove.")}
          </span>
        )}
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx("Remove {n} old records?", { n: total })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tx(
                "This permanently deletes them. It cannot be undone. The run is recorded in the change log.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => go(true)}
            >
              {tx("Remove permanently")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
