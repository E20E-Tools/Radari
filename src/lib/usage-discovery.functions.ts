import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { assertActiveAdmin } from "./admin-guard";
import { safeDbMessage } from "./safe-db-error";
import {
  ALIAS_ECOSYSTEMS,
  ALIAS_PATTERN,
  ORG_NAME,
  TOKEN_SECRET_DEFAULT,
  isValidTokenSecret,
  type UsageReport,
} from "./usage-discovery";

/**
 * Usage discovery server functions. Every call runs as the signed-in user, so the database
 * routines re-check the feature switch and the role (staff for reads and aliases, active admin for
 * organizations). Nothing here edits the radar; missing technologies go through the request flow.
 */
const friendly = (message: string, fallback: string) =>
  /not_authorized/.test(message)
    ? "You do not have permission for this."
    : /unknown_technology/.test(message)
      ? "That technology is no longer on the radar."
      : /not_found/.test(message)
        ? "It was already removed."
        : /check constraint|duplicate key/.test(message)
          ? fallback
          : safeDbMessage(message, "usage discovery");

export type UsageReportResult = { allowed: false } | ({ allowed: true } & UsageReport);

export const getUsageReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("usage_discovery")])
  .handler(async ({ context }): Promise<UsageReportResult> => {
    const { data, error } = await (context.supabase as SupabaseClient).rpc("usage_report");
    if (error) {
      if (/not_authorized/.test(error.message)) return { allowed: false };
      throw new Error(safeDbMessage(error.message, "usage discovery"));
    }
    const r = (data ?? {}) as Partial<UsageReport>;
    const isAdmin = r.is_admin === true;
    return {
      allowed: true,
      technologies: Array.isArray(r.technologies) ? r.technologies : [],
      missing: Array.isArray(r.missing) ? r.missing : [],
      missing_total: Number(r.missing_total ?? 0),
      aliases: Array.isArray(r.aliases) ? r.aliases : [],
      // Presence of the named env secret only, for admins; the value never leaves the server.
      orgs: (Array.isArray(r.orgs) ? r.orgs : []).map((o) => ({
        ...o,
        ...(isAdmin && o.token_secret
          ? {
              secret_configured:
                isValidTokenSecret(o.token_secret) && Boolean(process.env[o.token_secret]),
            }
          : {}),
      })),
      is_admin: isAdmin,
    };
  });

const orgInput = z
  .object({
    org: z.string().trim().regex(ORG_NAME, "Use the organization's GitHub login, e.g. my-company."),
    tokenSecret: z
      .string()
      .trim()
      .refine((s) => s === "" || isValidTokenSecret(s), {
        message: "Secret names are USAGE_GITHUB_TOKEN or USAGE_GITHUB_TOKEN_<SUFFIX>.",
      }),
    enabled: z.boolean(),
  })
  .strict();

export const saveUsageOrg = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("usage_discovery")])
  .validator((d: unknown) => orgInput.parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "usage:org");
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "usage:saveUsageOrg");
    const { error } = await db.rpc("usage_org_save", {
      _org: data.org,
      _token_secret: data.tokenSecret || TOKEN_SECRET_DEFAULT,
      _enabled: data.enabled,
    });
    if (error) throw new Error(friendly(error.message, "Could not save the organization."));
    return { ok: true };
  });

const idInput = z.object({ id: z.string().uuid() }).strict();

export const removeUsageOrg = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("usage_discovery")])
  .validator((d: unknown) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "usage:org");
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "usage:removeUsageOrg");
    const { error } = await db.rpc("usage_org_remove", { _id: data.id });
    if (error) throw new Error(friendly(error.message, "Could not remove the organization."));
    return { ok: true };
  });

/** Marks the organization due and runs one bounded pass now (the scheduled job does the same). */
export const scanUsageOrgNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("usage_discovery")])
  .validator((d: unknown) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "usage:scan");
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "usage:scanUsageOrgNow");
    const { error } = await db.rpc("usage_scan_request", { _id: data.id });
    if (error) throw new Error(friendly(error.message, "Could not start the scan."));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { runUsageDiscovery } = await import("./usage-discovery.server");
    const { orgs } = await runUsageDiscovery({ db: supabaseAdmin, maxOrgs: 1, budgetMs: 25_000 });
    const r = orgs[0];
    return r
      ? { status: r.status, scanned: r.scanned, unchanged: r.unchanged, error: r.error ?? null }
      : { status: "busy" as const, scanned: 0, unchanged: 0, error: null };
  });

const aliasInput = z
  .object({
    itemId: z.string().min(1).max(200).nullable(),
    ecosystem: z.enum(ALIAS_ECOSYSTEMS),
    alias: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        ALIAS_PATTERN,
        "Use the package name as written in the manifest; end with * for a prefix.",
      ),
  })
  .strict();

export const saveUsageAlias = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("usage_discovery")])
  .validator((d: unknown) => aliasInput.parse(d))
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "usage:saveUsageAlias");
    const { error } = await (context.supabase as SupabaseClient).rpc("usage_alias_save", {
      _item_id: data.itemId,
      _ecosystem: data.ecosystem,
      _alias: data.alias,
    });
    if (error) throw new Error(friendly(error.message, "Could not save the alias."));
    return { ok: true };
  });

export const removeUsageAlias = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("usage_discovery")])
  .validator((d: unknown) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "usage:removeUsageAlias");
    const { error } = await (context.supabase as SupabaseClient).rpc("usage_alias_remove", {
      _id: data.id,
    });
    if (error) throw new Error(friendly(error.message, "Could not remove the alias."));
    return { ok: true };
  });
