import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { grantAdoptClearance, withdrawAdoptClearance } from "@/lib/adopt-clearance.functions";
import { adoptClearanceKey, useAdoptClearance } from "./use-adopt-clearance";
import { CyberBriefCard } from "./ai-tools/WorkAiCards";

/**
 * Cybersecurity clearance before Adopt. Everyone sees whether it is cleared; Cybersecurity
 * approvers can clear (with what they checked) or withdraw. The database enforces the rule.
 */
export function AdoptClearancePanel({
  itemId,
  requestId,
}: {
  itemId?: string;
  requestId?: string;
}) {
  const { tx, fmtDate } = useI18n();
  const target = itemId ? { itemId } : { requestId: requestId! };
  const q = useAdoptClearance(target);
  const grant = useServerFn(grantAdoptClearance);
  const withdraw = useServerFn(withdrawAdoptClearance);
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!q.data) return null;
  const { clearance, canClear } = q.data;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      setNote("");
      toast.success(ok);
      await qc.invalidateQueries({ queryKey: adoptClearanceKey(target) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Could not save."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      aria-label={tx("Cybersecurity clearance for Adopt")}
      data-testid="adopt-clearance"
      className={`rounded-xl border p-4 text-sm ${clearance ? "border-primary/40 bg-primary/5" : "border-amber-500/50 bg-amber-500/10"}`}
    >
      <div className="flex items-start gap-3">
        {clearance ? (
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        ) : (
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-foreground" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="font-semibold text-foreground">
            {clearance
              ? tx("Cleared for Adopt by cybersecurity")
              : tx("Needs cybersecurity clearance before Adopt")}
          </h3>
          {clearance ? (
            <>
              <p className="text-muted-foreground">
                {tx("{who} · {date}", {
                  who: clearance.mine ? tx("You") : clearance.approvedBy,
                  date: fmtDate(clearance.approvedAt),
                })}
              </p>
              {clearance.note && (
                <p className="whitespace-pre-wrap text-foreground">{clearance.note}</p>
              )}
              <p className="text-xs text-muted-foreground">
                {tx(
                  "Valid for one move to Adopt within 90 days. The person who moves it must be someone else.",
                )}
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">
              {tx(
                "Moving to Adopt, or adding a new technology straight into Adopt, is blocked until a Cybersecurity approver records a clearance here. Admins cannot give this approval.",
              )}
            </p>
          )}
          {canClear && !clearance && (
            <div className="space-y-2 pt-2">
              <CyberBriefCard
                target={itemId ? { itemId } : { techRequestId: requestId! }}
                onUseNote={(n) => setNote(n.slice(0, 1000))}
              />
              <label className="block text-xs font-medium text-foreground" htmlFor="clr-note">
                {tx("What did you check? (security review, tests, conditions)")}
              </label>
              <textarea
                id="clr-note"
                rows={3}
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full rounded-md border border-border bg-background p-2 text-sm"
              />
              <Button
                size="sm"
                disabled={busy || note.trim().length < 10}
                onClick={() =>
                  void run(() => grant({ data: { ...target, note } }), tx("Cleared for Adopt."))
                }
              >
                <ShieldCheck className="size-4" aria-hidden="true" />
                {tx("Clear for Adopt")}
              </Button>
            </div>
          )}
          {clearance && canClear && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(() => withdraw({ data: { id: clearance.id } }), tx("Clearance withdrawn."))
              }
            >
              {tx("Withdraw clearance")}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
