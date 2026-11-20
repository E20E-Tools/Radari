import { z } from "zod";

export const STAGES = [
  "triage",
  "architecture",
  "security",
  "financial",
  "committee",
  "decided",
] as const;
export type Stage = (typeof STAGES)[number];
export type ReviewStage = Exclude<Stage, "decided">;
export const REVIEW_STAGES: ReviewStage[] = [
  "triage",
  "architecture",
  "security",
  "financial",
  "committee",
];
export type GovAction =
  | "comment"
  | "assign"
  | "set_financial"
  | "advance"
  | "approve"
  | "needs_info"
  | "reject"
  | "publish"
  | "reopen"
  | "attach";

export interface GovernancePolicy {
  quorum: number;
  allow_self_approval: boolean;
  allow_reopen: boolean;
  financial_default: boolean;
  sla_days: Record<ReviewStage, number>;
}
export const DEFAULT_POLICY: GovernancePolicy = {
  quorum: 2,
  allow_self_approval: false,
  allow_reopen: true,
  financial_default: false,
  sla_days: { triage: 2, architecture: 5, security: 5, financial: 5, committee: 7 },
};

export const stageLabels: Record<Stage, [string, string]> = {
  triage: ["Triage", "Triage"],
  architecture: ["Architecture review", "Architecture review"],
  security: ["Security review", "Security review"],
  financial: ["Financial / commercial review", "Financial / commercial review"],
  committee: ["Admin decision", "Admin decision"],
  decided: ["Decided", "Decided"],
};

export interface ActorContext {
  userId: string;
  isAdmin: boolean;
  isMember: boolean;
}
export interface RequestState {
  user_id: string;
  status: "pending" | "needs_info" | "approved" | "rejected" | "withdrawn";
  stage: Stage;
  published_at: string | null;
  assignee?: string | null;
  votedBy?: string[];
}

const REASON_REQUIRED: GovAction[] = [
  "comment",
  "advance",
  "needs_info",
  "reject",
  "publish",
  "reopen",
];
export const reasonRequired = (a: GovAction) => REASON_REQUIRED.includes(a);

/** Client-side mirror of the permission matrix enforced in public.request_act. Returns a reason when denied. */
export function canAct(
  action: GovAction,
  r: RequestState,
  who: ActorContext,
  policy: GovernancePolicy,
): string | null {
  const owner = r.user_id === who.userId;
  if (!who.isMember && !owner) return "not_allowed";
  if (
    ["advance", "approve", "needs_info", "reject", "publish"].includes(action) &&
    owner &&
    !policy.allow_self_approval
  )
    return "self_review";
  const open = r.status === "pending" || r.status === "needs_info";
  switch (action) {
    case "comment":
    case "attach":
      return null;
    // Committee review retired (Oct 2026): no assignment or stage steps; an admin decides.
    case "assign":
    case "set_financial":
    case "advance":
      return "retired";
    case "approve":
      if (!who.isAdmin) return "admins_only";
      return !open || r.stage === "decided" ? "closed" : null;
    case "needs_info":
      if (!who.isAdmin) return "admins_only";
      return r.status !== "pending" || r.stage === "decided" ? "wrong_stage" : null;
    case "reject":
      if (!who.isAdmin) return "admins_only";
      return !open || r.stage === "decided" ? "closed" : null;
    case "publish":
      if (!who.isAdmin) return "admins_only";
      if (r.published_at) return "already_published";
      return r.status === "approved" ? null : "not_approved";
    case "reopen":
      if (!who.isAdmin) return "admins_only";
      if (!policy.allow_reopen) return "reopen_disabled";
      return r.status === "rejected" ? null : "not_rejected";
  }
}

export const isOverdue = (dueAt: string | null | undefined, now = new Date()) =>
  Boolean(dueAt) && new Date(dueAt as string).getTime() < now.getTime();

export const policySchema = z.object({
  quorum: z.number().int().min(1).max(9),
  allow_self_approval: z.boolean(),
  allow_reopen: z.boolean(),
  financial_default: z.boolean(),
  sla_days: z.object(
    Object.fromEntries(REVIEW_STAGES.map((s) => [s, z.number().int().min(1).max(90)])) as Record<
      ReviewStage,
      z.ZodNumber
    >,
  ),
});

export const actSchema = z
  .object({
    id: z.string().uuid(),
    action: z.enum([
      "comment",
      "assign",
      "set_financial",
      "advance",
      "approve",
      "needs_info",
      "reject",
      "publish",
      "reopen",
      "attach",
    ]),
    reason: z.string().trim().max(5000),
    expectedRevision: z.number().int().nullable(),
    assignee: z.string().uuid().nullable().optional(),
    financial: z.boolean().nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (reasonRequired(v.action) && !v.reason)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A human-readable reason is required",
        path: ["reason"],
      });
    if (v.action === "assign" && !v.assignee)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Choose a reviewer",
        path: ["assignee"],
      });
  });

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
/**
 * Request attachment allowlist: MIME type → accepted file extensions. Mirrored by the
 * storage INSERT policy (extension check); HTML, SVG, scripts and executables are refused.
 */
export const ATTACHMENT_FORMATS: Record<string, readonly string[]> = {
  "application/pdf": ["pdf"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "text/plain": ["txt"],
  "text/csv": ["csv"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ["pptx"],
};
/** Value for the file input's accept attribute. */
export const ATTACHMENT_ACCEPT = Object.values(ATTACHMENT_FORMATS)
  .flat()
  .map((e) => `.${e}`)
  .join(",");
export const ATTACHMENT_ERROR =
  "File type not allowed. Use PDF, PNG, JPEG, WebP, GIF, TXT, CSV, DOCX, XLSX or PPTX.";
/** Content type from the validated extension, so storage MIME limits never reject a legitimate file. */
export function attachmentContentType(fileName: string): string {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  for (const [mime, exts] of Object.entries(ATTACHMENT_FORMATS))
    if (exts.includes(ext)) return mime;
  return "application/octet-stream";
}
export function attachmentPath(requestId: string, fileName: string, nonce: string) {
  const safe =
    fileName
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "_")
      .replace(/^\.+/, "")
      .slice(-120) || "file";
  return `${requestId}/${nonce}-${safe}`;
}
export function validateAttachment(file: { size: number; type: string; name?: string }) {
  if (file.size <= 0 || file.size > ATTACHMENT_MAX_BYTES) return "size";
  const exts = ATTACHMENT_FORMATS[file.type];
  if (!exts) return "type";
  // Type and extension must agree, so a renamed .html/.svg can't slip through.
  if (file.name !== undefined) {
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    if (!file.name.includes(".") || !exts.includes(ext)) return "type";
  }
  return null;
}
