import { z } from "zod";

export const ROLES = ["admin", "editor", "viewer"] as const;
export type AppRole = (typeof ROLES)[number];
export const roleSchema = z.enum(ROLES);

export const MAX_PAGE_SIZE = 100;
export const userQuerySchema = z.object({
  search: z.string().trim().max(255).default(""),
  role: z.union([roleSchema, z.literal("")]).default(""),
  page: z.number().int().min(1).max(100000).default(1),
  pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).default(25),
});
export type UserQuery = z.input<typeof userQuerySchema>;

export function toRange(q: z.output<typeof userQuerySchema>) {
  return { limit: q.pageSize, offset: (q.page - 1) * q.pageSize };
}

export function pageCount(total: number, pageSize: number) {
  return Math.max(1, Math.ceil(total / pageSize));
}

export type RoleError =
  | "admin_target"
  | "forbidden"
  | "last_admin"
  | "not_found"
  | "self"
  | "exists"
  | "failed"
  | "operator_review_required"
  | "deletion_disabled";

/** Maps database/auth errors to stable codes; never leaks raw provider messages. */
export function toRoleError(message: string | undefined | null): RoleError {
  const m = (message ?? "").toLowerCase();
  if (m === "operator_review_required") return "operator_review_required";
  if (m === "deletion_disabled") return "deletion_disabled";
  if (m.includes("last_admin")) return "last_admin";
  if (m.includes("forbidden") || m.includes("permission denied")) return "forbidden";
  if (m.includes("not_found")) return "not_found";
  if (m.includes("already")) return "exists";
  return "failed";
}

export const roleErrorText: Record<RoleError, string> = {
  admin_target: "Change this admin to another role before deleting the account.",
  forbidden: "Only administrators can change permissions.",
  last_admin: "This is the last active administrator — add another admin first.",
  not_found: "No account with this email.",
  self: "You can't change or remove your own admin access.",
  exists: "That email is already in use.",
  failed: "Could not complete the change.",
  operator_review_required: "Account state needs operator review. Do not retry.",
  deletion_disabled: "Account deletion is disabled.",
};
