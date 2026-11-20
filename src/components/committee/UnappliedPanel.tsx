import { Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { UNAPPLIED_ATTENTION_DAYS, unappliedApproved } from "@/lib/committee-followup";
import { applyCommitteeDecision } from "@/lib/committee-decisions.functions";
import { useI18n } from "@/lib/i18n";
import { committeeHomeQuery, committeeItemQuery, useCommitteeAction } from "./query";
import { Panel, StatusBadge } from "./ui";
import { fmtDate } from "./format";

/** Approved radar changes not applied yet, oldest first, with their age and an Apply action for editors. */
export function UnappliedPanel() {
  const { t, tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeHomeQuery());
  const ring = (r: string | null) => (r ? t(`ring.${r}` as never) : "—");
  const effect = (r: {
    decision: string | null;
    fromRing: string | null;
    toRing: string | null;
  }) =>
    r.decision === "add"
      ? `$→ ${ring(r.toRing)}`
      : r.decision === "remove"
        ? `${ring(r.fromRing)} $→ ${tx("removed")}`
        : `${ring(r.fromRing)} $→ ${ring(r.toRing)}`;
  const qc = useQueryClient();
  const apply = useServerFn(applyCommitteeDecision);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const rows = unappliedApproved(data.unapplied);
  if (!rows.length) return null;
  return (
    <Panel
      id="cm-unapplied"
      title={tx("Approved but not yet applied ({length})", { length: rows.length })}
    >
      {confirmationDialog}
      <p className="mb-3 text-sm text-muted-foreground">
        {tx(
          "Approved radar changes waiting for a radar editor. Changes older than {days} days are flagged.",
          { days: UNAPPLIED_ATTENTION_DAYS },
        )}
      </p>
      <ul className="space-y-2">
        {rows.map((r) => {
          const late = r.ageDays > UNAPPLIED_ATTENTION_DAYS;
          return (
            <li
              key={r.id}
              className={`flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm ${late ? "border-warning/60 bg-warning/10" : "border-border"}`}
            >
              <span className="min-w-0 flex-1 basis-full [overflow-wrap:anywhere] sm:basis-0">
                <Link
                  to="/manage/committee/items/$itemId"
                  params={{ itemId: r.id }}
                  className="font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {tl(r.title)}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {effect(r)} · {r.meetingTitle} · {r.decidedAt ? fmtDate(r.decidedAt) : "—"}
                </span>
              </span>
              <StatusBadge tone={late ? "warning" : "neutral"}>
                {tx("{n} day(s) waiting", { n: r.ageDays })}
              </StatusBadge>
              {data.canEdit && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    if (
                      !(await confirm(
                        tx("Apply to the radar: {title} — {v}.", {
                          title: r.title,
                          v: effect(r),
                        }),
                        {
                          title: tx("Apply this decision to the radar?"),
                          confirmLabel: tx("Apply to radar"),
                        },
                      ))
                    )
                      return;
                    await run(async () => {
                      const page = await qc.fetchQuery(committeeItemQuery(r.id));
                      return apply({
                        data: { id: r.id, expectedRevision: page.technology?.revision ?? null },
                      });
                    }, "Applied to the radar");
                  }}
                >
                  {tx("Apply to radar")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
