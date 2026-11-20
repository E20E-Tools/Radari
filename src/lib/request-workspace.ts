import { z } from "zod";
import { validateItemFields } from "./item-field-rules";
import type { RadarItem } from "./radar-types";
import { sixMonthLimit } from "./technology-policy";

export const requestAccessSchema = z.object({
  installed: z.boolean(),
  admin: z.boolean(),
  staff: z.boolean(),
  cybersecurity: z.boolean(),
  quadrants: z.array(z.string()),
  editableItems: z.array(z.string()),
});
export type RequestAccess = z.infer<typeof requestAccessSchema>;
export const requestActionSchema = z.object({
  id: z.string().uuid(),
  revision: z.number().int().positive(),
  action: z.enum(["approve", "reject", "needs_info", "security_approve"]),
  reason: z.string().trim().min(1).max(5000),
});
export const workspaceDraftSchema = z
  .object({
    id: z.string().uuid().optional(),
    revision: z.number().int().positive().optional(),
    itemId: z.string().max(120).nullable(),
    item: z.custom<RadarItem>((v) => !!v && typeof v === "object" && !Array.isArray(v)),
    requesterName: z.string().trim().min(1).max(150),
    opportunities: z.string().trim().min(1).max(5000),
    reason: z.string().trim().min(3).max(300),
  })
  .superRefine((draft, ctx) => {
    for (const error of validateItemFields(draft.item))
      ctx.addIssue({ code: "custom", message: error });
    if (!draft.item.name?.trim())
      ctx.addIssue({ code: "custom", message: "A technology name is required." });
    if (
      draft.item.strategyObjective !== undefined &&
      (typeof draft.item.strategyObjective !== "string" ||
        draft.item.strategyObjective.length > 2000)
    )
      ctx.addIssue({
        code: "custom",
        message: "Strategy Objective must be text of at most 2000 characters.",
      });
    if (!["Commercial", "Opensource"].includes(draft.item.license ?? ""))
      ctx.addIssue({ code: "custom", message: "Choose Commercial or Opensource." });
    if (draft.id && !draft.revision)
      ctx.addIssue({ code: "custom", message: "Request revision is required." });
  });
export function requestReviewLimit(created: string, lastReviewed?: string | null) {
  return sixMonthLimit(lastReviewed ?? created.slice(0, 10));
}
