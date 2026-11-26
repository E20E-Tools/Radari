import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { featureGuard } from "./features.functions";
import { dbError } from "./safe-db-error";
import {
  normaliseTarget,
  targetErrors,
  TICKET_EVENTS,
  TICKET_PROVIDERS,
  TICKET_SECRETS,
  type TicketEvent,
  type TicketProvider,
  type TicketTarget,
} from "./ticketing";

/** The staged schema is not installed yet (PostgREST/PostgreSQL "missing" codes). */
const notInstalled = (code?: string) =>
  ["PGRST202", "PGRST205", "42883", "42P01"].includes(code ?? "");

export interface TicketConnectorView extends TicketTarget {
  enabled: boolean;
  events: TicketEvent[];
  test_status: "untested" | "ok" | "failed";
  last_test_at: string | null;
  last_error: string | null;
  delivery_released: boolean;
}
export interface TicketQueueView {
  id: number;
  event: TicketEvent;
  item_id: string | null;
  name: string;
  status: string;
  attempts: number;
  last_error: string | null;
  ticket_key: string | null;
  ticket_url: string | null;
  ticket_status: string | null;
  created_at: string;
}

/** Admin read: settings, which secrets exist (names only) and the latest queued tickets. */
export const getTicketing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ticketing")])
  .handler(async ({ context }) => {
    const db = await assertActiveAdmin(context, "ticketing.read");
    const secrets = Object.fromEntries(
      TICKET_PROVIDERS.map((p) => [p, TICKET_SECRETS[p].every((s) => Boolean(process.env[s]))]),
    ) as Record<TicketProvider, boolean>;
    const { data: conn, error } = await db
      .from("ticket_connector")
      .select(
        "enabled,provider,jira_site,jira_project,jira_issue_type,azdo_org,azdo_project,azdo_work_item_type,events,test_status,last_test_at,last_error,delivery_released",
      )
      .eq("id", 1)
      .maybeSingle();
    if (error) {
      if (notInstalled(error.code))
        return { installed: false as const, secrets, connector: null, queue: [] };
      throw dbError(error.message);
    }
    const { data: rows, error: qError } = await db
      .from("ticket_queue")
      .select(
        "id,event,item_id,summary,status,attempts,last_error,ticket_key,ticket_url,ticket_status,created_at",
      )
      .order("id", { ascending: false })
      .limit(50);
    if (qError) throw dbError(qError.message);
    return {
      installed: true as const,
      secrets,
      connector: conn as TicketConnectorView | null,
      queue: (rows ?? []).map((r) => ({
        id: Number(r.id),
        event: r.event as TicketEvent,
        item_id: r.item_id as string | null,
        name: String((r.summary as { name?: string } | null)?.name ?? r.item_id ?? "—"),
        status: String(r.status),
        attempts: Number(r.attempts),
        last_error: r.last_error as string | null,
        ticket_key: r.ticket_key as string | null,
        ticket_url: r.ticket_url as string | null,
        ticket_status: r.ticket_status as string | null,
        created_at: String(r.created_at),
      })) satisfies TicketQueueView[],
    };
  });

const saveInput = z.object({
  provider: z.enum(["jira", "azure_devops"]).nullable(),
  jira_site: z.string().max(80).nullable(),
  jira_project: z.string().max(20).nullable(),
  jira_issue_type: z.string().max(60).nullable(),
  azdo_org: z.string().max(60).nullable(),
  azdo_project: z.string().max(64).nullable(),
  azdo_work_item_type: z.string().max(60).nullable(),
  events: z.array(z.enum(TICKET_EVENTS)).max(TICKET_EVENTS.length),
  enabled: z.boolean(),
});

/** Admin save (database function: MFA when required, audited, never touches the delivery hold). */
export const saveTicketing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ticketing")])
  .validator((d: unknown) => saveInput.parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "ticketing.save");
    const target = normaliseTarget(data);
    const errors = targetErrors(target);
    if (errors.length) throw new Error(`invalid_settings: ${errors.join(", ")}`);
    if (data.enabled && !TICKET_SECRETS[target.provider!]?.every((s) => process.env[s]))
      throw new Error("missing_secrets");
    const { error } = await db.rpc("ticket_connector_save", {
      _p: { ...target, events: data.events, enabled: data.enabled },
    });
    if (error) throw dbError(error.message);
    return { ok: true };
  });

/** Admin connection test: one read-only call to the configured project. Creates nothing. */
export const testTicketing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ticketing")])
  .handler(async ({ context }) => {
    const db = await assertActiveAdmin(context, "ticketing.test");
    const { data: conn, error } = await db
      .from("ticket_connector")
      .select(
        "provider,jira_site,jira_project,jira_issue_type,azdo_org,azdo_project,azdo_work_item_type",
      )
      .eq("id", 1)
      .maybeSingle();
    if (error) throw dbError(error.message);
    const target = normaliseTarget((conn ?? {}) as Record<string, unknown>);
    const { testTicketTarget } = await import("./ticketing.server");
    const result = await testTicketTarget(target);
    // Recorded by the service role so a browser can never mark a connector as tested itself.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const svc: SupabaseClient = supabaseAdmin;
    const { error: writeError } = await svc.rpc("ticket_connector_test_result", {
      _actor: context.userId,
      _ok: result.ok,
      _error: result.ok ? null : result.error,
    });
    if (writeError) throw dbError(writeError.message);
    return result;
  });

const idInput = z.object({ id: z.number().int().positive() });
export const retryTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ticketing")])
  .validator((d: unknown) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "ticketing.retry");
    const { data: ok, error } = await db.rpc("ticket_retry", { _id: data.id });
    if (error) throw dbError(error.message);
    return { ok: ok === true };
  });
export const discardTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ticketing")])
  .validator((d: unknown) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const db = await assertActiveAdmin(context, "ticketing.discard");
    const { data: ok, error } = await db.rpc("ticket_discard", { _id: data.id });
    if (error) throw dbError(error.message);
    return { ok: ok === true };
  });
