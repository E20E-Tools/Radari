import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import {
  getCommitteeAttention,
  getCommitteeHome,
  getCommitteeMeeting,
} from "@/lib/committee-meetings.functions";
import { getMyCommitteeBallot } from "@/lib/committee-votes.functions";
import { getCommitteeRules } from "@/lib/committee-members.functions";
import { getCommitteeItem } from "@/lib/committee-agenda.functions";
import { getCommitteeKpis, getCommitteePack } from "@/lib/committee-reports.functions";
import { listCommitteeDecisions } from "@/lib/committee-decisions.functions";

/** Private committee reads: short-lived and dropped on account switch; the server checks every read. */
const priv = { staleTime: 15_000, gcTime: 60_000, retry: false } as const;
export const committeeHomeQuery = () =>
  queryOptions({ queryKey: ["committee", "home"], queryFn: () => getCommitteeHome(), ...priv });
export const committeeMeetingQuery = (id: string) =>
  queryOptions({
    queryKey: ["committee", "meeting", id],
    queryFn: () => getCommitteeMeeting({ data: { id } }),
    ...priv,
  });
export const committeeItemQuery = (id: string) =>
  queryOptions({
    queryKey: ["committee", "item", id],
    queryFn: () => getCommitteeItem({ data: { id } }),
    ...priv,
  });
/** The signed-in linked member's own ballot (the database resolves the member). */
export const committeeBallotQuery = () =>
  queryOptions({
    queryKey: ["committee", "ballot"],
    queryFn: () => getMyCommitteeBallot(),
    ...priv,
  });
/** Admin overview attention counts (unapplied approvals over 7 days, overdue follow-ups). */
export const committeeAttentionQuery = () =>
  queryOptions({
    queryKey: ["committee", "attention"],
    queryFn: () => getCommitteeAttention(),
    ...priv,
  });
export const committeeRulesQuery = () =>
  queryOptions({
    queryKey: ["committee", "rules"],
    queryFn: () => getCommitteeRules(),
    ...priv,
  });

export const committeeDecisionsQuery = () =>
  queryOptions({
    queryKey: ["committee", "decisions"],
    queryFn: () => listCommitteeDecisions(),
    ...priv,
  });

/** Pre-read pack (managers and linked members; the database decides). Signed file links expire in 15 minutes. */
export const committeePackQuery = (id: string) =>
  queryOptions({
    queryKey: ["committee", "pack", id],
    queryFn: () => getCommitteePack({ data: { id } }),
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000,
    retry: false,
  });
/** Committee KPI source rows (managers). */
export const committeeKpisQuery = () =>
  queryOptions({ queryKey: ["committee", "kpis"], queryFn: () => getCommitteeKpis(), ...priv });

export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Runs a committee change, shows a clear success/error message (in the selected language) and refreshes every committee view. */
export function useCommitteeAction() {
  const qc = useQueryClient();
  const { tl } = useI18n();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setBusy(true);
      try {
        const r = await fn();
        if (success) toast.success(tl(success));
        await qc.invalidateQueries({ queryKey: ["committee"] });
        return r;
      } catch (e) {
        toast.error(tl(errText(e)));
        await qc.invalidateQueries({ queryKey: ["committee"] });
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [qc, tl],
  );
  return { run, busy };
}
