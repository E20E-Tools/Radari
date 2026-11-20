import { fetchWithTimeout, OUTBOUND_TIMEOUTS } from "@/lib/http-guard";
import { dbError } from "./safe-db-error";
import { featureGuard } from "./features.functions";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  connectorDef,
  deriveStatus,
  requireUpdatedConnector,
  sanitizeConfig,
} from "@/lib/integrations";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function requireAdmin(context: { supabase: any; userId: string }, target: string) {
  const { data } = await context.supabase.rpc("is_active_admin", { _user_id: context.userId });
  if (!data) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.rpc("audit_record", {
      _actor: context.userId,
      _action: "admin.denied",
      _target: target,
      _outcome: "denied",
    });
    throw new Error("Admins only");
  }
}

/** Admin-only: which required server secrets exist (names only, never values). */
export const connectorSecretStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("integrations_center")])
  .handler(async ({ context }) => {
    await requireAdmin(context, "integrations");
    const { CONNECTORS } = await import("@/lib/integrations");
    return Object.fromEntries(
      CONNECTORS.map((c) => [c.key, c.secrets.every((s) => Boolean(process.env[s]))]),
    );
  });

export const saveConnector = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("integrations_center")])
  .inputValidator((d: unknown) =>
    z
      .object({
        key: z.string().max(40),
        enabled: z.boolean(),
        syncApproved: z.boolean(),
        config: z.record(z.string(), z.unknown()),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context, `integration:${data.key}`);
    const def = connectorDef(data.key);
    if (!def) throw new Error("Unknown connector");
    const present = def.secrets.every((s) => Boolean(process.env[s]));
    const { data: rows, error } = await context.supabase
      .from("integration_connectors")
      .update({
        config: sanitizeConfig(data.key, data.config),
        enabled: data.enabled && present,
        sync_approved: data.syncApproved && present,
        ...(present ? {} : { status: "not_configured" }),
      })
      .eq("key", data.key)
      .select("key");
    if (error) throw dbError(error.message);
    requireUpdatedConnector(rows, data.key);
    return { ok: true, enabledAllowed: present };
  });

/** Connection test. Without the required secrets nothing is called and the connector stays "Not configured". */
export const testConnector = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("integrations_center")])
  .inputValidator((d: unknown) => z.object({ key: z.string().max(40) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context, `integration:${data.key}`);
    const def = connectorDef(data.key);
    if (!def) throw new Error("Unknown connector");
    const present = def.secrets.every((s) => Boolean(process.env[s]));
    let test: "pass" | "fail" | "skipped" = "skipped";
    let message = "missing_secrets";
    if (present && data.key === "github") {
      try {
        const res = await fetchWithTimeout(
          "https://api.github.com/rate_limit",
          {
            headers: {
              Authorization: `Bearer ${process.env["GITHUB_TOKEN"]}`,
              "User-Agent": "tech-radar",
            },
            redirect: "manual",
          },
          OUTBOUND_TIMEOUTS.integrationTest,
        );
        test = res.ok ? "pass" : "fail";
        message = res.ok ? "ok" : `http_${res.status}`;
      } catch {
        test = "fail";
        message = "network_error";
      }
    } else if (present) {
      message = "live_test_not_implemented";
    }
    const status = deriveStatus(present, test);
    const { data: rows, error } = await context.supabase
      .from("integration_connectors")
      .update({
        status,
        last_test_at: new Date().toISOString(),
        last_error: test === "pass" ? null : message,
      })
      .eq("key", data.key)
      .select("key");
    if (error) throw dbError(error.message);
    requireUpdatedConnector(rows, data.key);
    return { status, message };
  });
