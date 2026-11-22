import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { addAdoptRecheck, getAdoptRecheck } from "@/lib/cyber-review.functions";
import { CyberBriefCard } from "./ai-tools/WorkAiCards";

const key = (itemId: string) => ["adopt-recheck", itemId] as const;

/**
 * Yearly security re-check for a technology in Adopt. Everyone signed in sees when it was last
 * checked and whether it is due; Cybersecurity approvers record "still approved" or a concern.
 */
export function AdoptRecheckPanel({ itemId }: { itemId: string }) {
  const { tx, fmtDate } = useI18n();
  const load = useServerFn(getAdoptRecheck);
  const add = useServerFn(addAdoptRecheck);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: key(itemId),
    queryFn: () => load({ data: { itemId } }),
    staleTime: 60_000,
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!q.data) return null;
  const { due, lastCheckedAt, canCheck, history } = q.data;
  const save = async (outcome: "still_approved" | "concern") => {
    setBusy(true);
    try {
      await add({ data: { itemId, outcome, note } });
      setNote("");
      toast.success(
        outcome === "concern"
          ? tx("Concern recorded. Admins were notified.")
          : tx("Re-check recorded."),
      );
      await qc.invalidateQueries({ queryKey: key(itemId) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Could not save."));
    } finally {
      setBusy(false);
    }
  };
  const lastConcern = history[0]?.outcome === "concern";
  const attention = due || lastConcern;
  return (
    <section
      aria-label={tx("Yearly security re-check")}
      data-testid="adopt-recheck"
      className={`rounded-xl border p-4 text-sm ${attention ? "border-amber-500/50 bg-amber-500/10" : "border-primary/40 bg-primary/5"}`}
    >
      <div className="flex items-start gap-3">
        {attention ? (
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-foreground" aria-hidden="true" />
        ) : (
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="font-semibold text-foreground">
            {lastConcern
              ? tx("Security concern raised")
              : due
                ? tx("Security re-check due")
                : tx("Security re-checked within the last year")}
          </h3>
          <p className="text-muted-foreground">
            {lastCheckedAt
              ? tx("Last checked {date}. Technologies in Adopt are re-checked every year.", {
                  date: fmtDate(lastCheckedAt),
                })
              : tx(
                  "No security check recorded since it entered Adopt. Technologies in Adopt are re-checked every year.",
                )}
          </p>
          {history.length > 0 && (
            <ul className="space-y-1 pt-1">
              {history.slice(0, 3).map((h) => (
                <li key={h.at} className="text-foreground">
                  <span className="font-medium">
                    {h.outcome === "concern" ? tx("Concern") : tx("Still approved")}
                  </span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {h.by} · {fmtDate(h.at)}
                  </span>
                  <span className="block whitespace-pre-wrap text-muted-foreground">{h.note}</span>
                </li>
              ))}
            </ul>
          )}
          {canCheck && (
            <div className="space-y-2 pt-2">
              <CyberBriefCard target={{ itemId }} onUseNote={(n) => setNote(n.slice(0, 2000))} />
              <label
                className="block text-xs font-medium text-foreground"
                htmlFor={`recheck-${itemId}`}
              >
                {tx("What did you check? (vendor report, known issues, version in use)")}
              </label>
              <textarea
                id={`recheck-${itemId}`}
                rows={3}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-md border border-border bg-background p-2 text-sm"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={busy || note.trim().length < 10}
                  onClick={() => void save("still_approved")}
                >
                  <ShieldCheck className="size-4" aria-hidden="true" />
                  {tx("Still approved")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || note.trim().length < 10}
                  onClick={() => void save("concern")}
                >
                  <ShieldAlert className="size-4" aria-hidden="true" />
                  {tx("Raise a concern")}
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link to="/cyber-review">{tx("Open the cybersecurity work list")}</Link>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
