import { dbError } from "./safe-db-error";
import { featureGuard } from "./features.functions";
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  isValidSecretName,
  TEAMS_SECRET_DEFAULT,
  isValidWebhookUrl,
  maskUrl,
  testPayload,
  webhookEvents,
  type WebhookKind,
  type WebhookEvent,
  type WebhookChannel,
} from "@/lib/team-webhooks";

import { assertAdmin } from "./admin-guard";
export const getTeamWebhooks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("webhooks")])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;
    const { data, error } = await admin.from("webhook_channels").select("*").order("created_at");
    if (error) throw error;
    const { count, error: countError } = await admin
      .from("team_webhook_queue")
      .select("id", { count: "exact", head: true })
      .is("sent_at", null);
    if (countError) throw countError;
    const { data: deadRows } = await admin
      .from("webhook_deliveries")
      .select("queue_id, channel_id, attempts, last_error")
      .eq("status", "dead")
      .order("queue_id", { ascending: false })
      .limit(50);
    const names = new Map((data as WebhookChannel[]).map((c) => [c.id, c.name]));
    const { resolveTeamsUrl } = await import("@/lib/team-webhooks.server");
    const { data: teamsFlag } = await admin
      .from("feature_flags")
      .select("enabled")
      .eq("key", "teams_notifications")
      .maybeSingle();
    return {
      teamsEnabled: teamsFlag?.enabled === true,
      // Presence only — the secret value never leaves the server.
      defaultSecretConfigured: resolveTeamsUrl(TEAMS_SECRET_DEFAULT) !== null,
      dead: (deadRows ?? []).map((d) => ({
        queueId: Number(d.queue_id),
        channel: names.get(d.channel_id) ?? "—",
        attempts: d.attempts as number,
        error: String(d.last_error ?? ""),
      })),
      channels: (data as WebhookChannel[]).map((c) => ({
        ...c,
        url: c.kind === "teams" ? "" : maskUrl(c.url),
        secretConfigured: c.kind === "teams" ? resolveTeamsUrl(c.url_secret) !== null : true,
      })),
      pending: count ?? 0,
    };
  });
type SaveInput = {
  id?: string;
  name: string;
  kind: WebhookKind;
  url: string;
  urlSecret?: string;
  events: WebhookEvent[];
  enabled: boolean;
};
export const saveTeamWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("webhooks")])
  .inputValidator((i: SaveInput) => {
    if (
      !i ||
      !["slack", "teams"].includes(i.kind) ||
      !Array.isArray(i.events) ||
      i.events.some((e) => !webhookEvents.includes(e)) ||
      !i.events.length ||
      !i.name?.trim() ||
      i.name.trim().length > 100 ||
      typeof i.enabled !== "boolean" ||
      (i.kind === "teams" && !isValidSecretName(String(i.urlSecret ?? "")))
    )
      throw new Error("Invalid channel");
    return {
      ...i,
      name: i.name.trim(),
      url: String(i.url ?? "").trim(),
      urlSecret: i.kind === "teams" ? String(i.urlSecret) : undefined,
      events: [...new Set(i.events)],
    };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;
    if (data.kind === "teams") {
      // Teams: the URL stays in the named server secret; saving never sends. "Send test" marks it ok.
      let keepStatus = false;
      if (data.id) {
        const { data: existing, error } = await admin
          .from("webhook_channels")
          .select("kind,url_secret")
          .eq("id", data.id)
          .single();
        if (error) throw error;
        if (existing.kind !== "teams") return { ok: false, error: "invalid_url" };
        keepStatus = existing.url_secret === data.urlSecret;
      }
      const values = {
        name: data.name,
        kind: "teams",
        url: "",
        url_secret: data.urlSecret,
        events: data.events,
        enabled: data.enabled,
        updated_by: context.userId,
        ...(keepStatus ? {} : { test_status: "untested", tested_at: null }),
      };
      const { error } = data.id
        ? await admin.from("webhook_channels").update(values).eq("id", data.id)
        : await admin.from("webhook_channels").insert(values);
      if (error) throw error;
      return { ok: true, error: "" };
    }
    let url = data.url;
    if (data.id && !url) {
      const { data: existing, error } = await admin
        .from("webhook_channels")
        .select("url,kind")
        .eq("id", data.id)
        .single();
      if (error) throw error;
      if (existing.kind !== data.kind) return { ok: false, error: "invalid_url" };
      url = existing.url;
    }
    if (!isValidWebhookUrl(data.kind, url)) return { ok: false, error: "invalid_url" };
    const { postWebhook } = await import("@/lib/team-webhooks.server");
    const ping = await postWebhook(data.kind, url, testPayload(data.kind));
    if (!ping.ok) return { ok: false, error: ping.error };
    const values = {
      name: data.name,
      kind: data.kind,
      url,
      events: data.events,
      enabled: data.enabled,
      tested_at: new Date().toISOString(),
      updated_by: context.userId,
    };
    const query = data.id
      ? admin.from("webhook_channels").update(values).eq("id", data.id)
      : admin.from("webhook_channels").insert(values);
    const { error } = await query;
    if (error) throw error;
    return { ok: true, error: "" };
  });
/** Sends one test card to a Teams channel; only a passing test marks the channel "ok". */
export const testTeamWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("webhooks")])
  .inputValidator((i: { id: string }) => {
    if (!i?.id || typeof i.id !== "string" || i.id.length > 64) throw new Error("Missing channel");
    return { id: i.id };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;
    const { data: channel, error } = await admin
      .from("webhook_channels")
      .select("id,kind,url_secret")
      .eq("id", data.id)
      .single();
    if (error) throw error;
    if (channel.kind !== "teams") return { ok: false, error: "not_teams" };
    const { postWebhook, resolveTeamsUrl } = await import("@/lib/team-webhooks.server");
    const url = resolveTeamsUrl(channel.url_secret);
    const result = url
      ? await postWebhook(
          "teams",
          url,
          testPayload(
            "teams",
            (process.env["SITE_URL"] || "https://radar.e20e.tools").replace(/\/$/, ""),
          ),
        )
      : { ok: false, error: "missing_secret" };
    const now = new Date().toISOString();
    const { error: writeError } = await admin
      .from("webhook_channels")
      .update({
        test_status: result.ok ? "ok" : "failed",
        last_test_at: now,
        ...(result.ok ? { tested_at: now } : {}),
        updated_by: context.userId,
      })
      .eq("id", data.id);
    if (writeError) throw writeError;
    return { ok: result.ok, error: result.error };
  });

export const deleteTeamWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("webhooks")])
  .inputValidator((i: { id: string; disable?: boolean }) => {
    if (!i?.id) throw new Error("Missing channel");
    return i;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;
    const query = data.disable
      ? admin.from("webhook_channels").update({ enabled: false, updated_by: context.userId })
      : admin.from("webhook_channels").delete();
    const { error } = await query.eq("id", data.id);
    if (error) throw error;
    return { ok: true };
  });

/** Sends any queued ring-move notifications right away (admins/editors after a move). */
export const flushTeamWebhooksNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("webhooks")])
  .handler(async ({ context }) => {
    const { data } = await context.supabase.rpc("can_edit_items", { _user_id: context.userId });
    if (!data) return { sent: 0 };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { flushTeamWebhooks } = await import("@/lib/team-webhooks.server");
    return { sent: await flushTeamWebhooks(supabaseAdmin) };
  });

/** Admin "Retry" for deliveries parked as dead after repeated failures. */
export const retryDeadWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("webhooks")])
  .inputValidator((i: { queueId: number }) => {
    if (!Number.isInteger(i?.queueId) || i.queueId < 1) throw new Error("Invalid row");
    return i;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.rpc("webhook_retry_dead", { _queue_id: data.queueId });
    if (error) throw dbError(error.message);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { flushTeamWebhooks } = await import("@/lib/team-webhooks.server");
    return { sent: await flushTeamWebhooks(supabaseAdmin) };
  });
