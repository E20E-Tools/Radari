import { STAGES, isOverdue, type Stage } from "./governance";
import type { TechnologyRequest } from "./technology-requests";

export interface ProposalAssignment {
  request_id: string;
  stage: string;
  reviewer_id: string;
}
export interface ProposalDecision {
  request_id: string;
  stage: string;
  round: number;
  actor_id: string;
  action: string;
}
export function groupProposals(
  requests: TechnologyRequest[],
  assignments: ProposalAssignment[],
  decisions: ProposalDecision[],
  userId: string,
  now = new Date(),
) {
  const open = requests.filter((r) => r.status === "pending" || r.status === "needs_info");
  const groups = STAGES.map((stage: Stage) => ({
    stage,
    requests: open.filter((r) => r.stage === stage),
  }));
  const mine = open.filter(
    (r) =>
      assignments.some(
        (a) => a.request_id === r.id && a.stage === r.stage && a.reviewer_id === userId,
      ) &&
      !decisions.some(
        (d) =>
          d.request_id === r.id &&
          d.stage === r.stage &&
          d.round === r.round &&
          d.actor_id === userId &&
          ["advance", "approve", "needs_info", "reject"].includes(d.action),
      ),
  );
  const overdue = open.filter((r) => isOverdue(r.stage_due_at, now));
  return { groups, mine, overdue };
}
