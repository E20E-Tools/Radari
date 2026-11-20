import { z } from "zod";
import type { RingId } from "./radar-types";

const short = z.string().trim().min(1).max(150);
const long = z.string().trim().min(1).max(5000);
export const requestPayloadSchema = z.object({
  name: short,
  requesterName: short,
  department: short,
  ring: z.enum(["adopt", "trial", "assess", "hold"]),
  quadrant: short,
  description: long,
  opportunities: long,
  reason: long,
});
export const submitRequestSchema = z
  .object({
    kind: z.enum(["add", "move"]),
    itemId: z.string().max(200).nullable(),
    payload: requestPayloadSchema,
  })
  .superRefine((v, ctx) => {
    if (v.kind === "move" && !v.itemId)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select a technology",
        path: ["itemId"],
      });
  });
export const reviewRequestSchema = z
  .object({
    id: z.string().uuid(),
    decision: z.enum(["approved", "rejected", "needs_info"]),
    note: z.string().trim().max(5000),
  })
  .superRefine((v, ctx) => {
    if (v.decision !== "approved" && !v.note)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Explain the decision",
        path: ["note"],
      });
  });
export type RequestPayload = z.infer<typeof requestPayloadSchema> & { fromRing?: RingId };
export type RequestStatus = "pending" | "needs_info" | "approved" | "rejected" | "withdrawn";
export interface TechnologyRequest {
  id: string;
  user_id: string;
  kind: "add" | "move" | "edit" | "remove";
  item_id: string | null;
  payload: RequestPayload;
  status: RequestStatus;
  created_at: string;
  updated_at: string;
  conversation: {
    author: string;
    userId?: string;
    action: string;
    message: string;
    date: string;
    /** "committee" when written by the committee outcome trigger. */
    source?: string;
    /** Reviewer return: the information the requester still needs to add. */
    missing?: string[];
    /** Reviewer adjustment before approval: field → original and new value. */
    changes?: Record<string, { from?: string | null; to: string }>;
  }[];
  stage: import("./governance").Stage;
  financial_required: boolean;
  revision: number;
  round: number;
  stage_due_at: string | null;
  decided_at: string | null;
  published_at: string | null;
  published_by: string | null;
  /** Committee progress added by the list function (never stored on the request). */
  committee?: "pending" | "decided";
  /** Stored by committee triggers: pending while on an open agenda, else the final outcome. */
  committee_outcome?: "pending" | "approved" | "rejected" | "deferred" | "changes_requested" | null;
  /** First reviewer comment in the current round, added by the list function. */
  review_started_at?: string | null;
}
export const statusLabels: Record<RequestStatus, [string, string]> = {
  pending: ["Pending review", "Pending review"],
  needs_info: ["More information needed", "More information needed"],
  approved: ["Approved", "Approved"],
  rejected: ["Rejected", "Rejected"],
  withdrawn: ["Withdrawn", "Withdrawn"],
};
