import { fetchWithTimeout, OUTBOUND_TIMEOUTS } from "@/lib/http-guard";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cardPayload,
  isSummaryEvent,
  ringMoveCardInput,
  summaryCardInput,
} from "@/lib/teams-cards";
import {
  isValidWebhookUrl,
  isValidSecretName,
  channelReady,
  eventPayload,
  matchesEvent,
  deliveryDecision,
  retryAfterMs,
  MAX_DELIVERY_ATTEMPTS,
  type RingMove,
  type WebhookKind,
  type WebhookChannel,
  type WebhookEvent,
  type DeliveryState,
} from "@/lib/team-webhooks";

/**
 * Isolated browser tests only: the disposable runner sets a loopback stub and a fake service key.
 * A real deployment always has a real service key, so this redirect can never activate there.
 */
function isolatedStub(): string | null {
  const stub = process.env["E2E_WEBHOOK_STUB"];
  return stub &&
    process.env["SUPABASE_SERVICE_ROLE_KEY"] === "e2e-not-a-real-key" &&
    /^http:\/\/127\.0\.0\.1:\d{2,5}\/[\w/-]*$/.test(stub)
    ? stub
    : null;
}

/** Teams URL from its server env secret (the database stores only the secret's name). */
export function resolveTeamsUrl(secretName: string | null | undefined): string | null {
  if (!secretName || !isValidSecretName(secretName)) return null;
  const url = (process.env[secretName] ?? "").trim();
  return isValidWebhookUrl("teams", url) ? url : null;
}
export function channelUrl(c: Pick<WebhookChannel, "kind" | "url" | "url_secret">): string | null {
  return c.kind === "teams" ? resolveTeamsUrl(c.url_secret) : c.url || null;
}

/** Never include remote response bodies: they may echo webhook secrets. */
export async function postWebhook(
  kind: WebhookKind,
  url: string,
  body: unknown,
): Promise<{ ok: boolean; error: string; retryMs?: number }> {
  if (!isValidWebhookUrl(kind, url)) return { ok: false, error: "invalid_url" };
  try {
    const res = await fetchWithTimeout(
      isolatedStub() ?? url,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "manual",
      },
      OUTBOUND_TIMEOUTS.webhook,
    );
    if (res.status === 429)
      return {
        ok: false,
        error: "http_429",
        retryMs: retryAfterMs(res.headers.get("Retry-After")),
      };
    return { ok: res.ok, error: res.ok ? "" : `http_${res.status}` };
  } catch {
    return { ok: false, error: "network" };
  }
}

export async function flushTeamWebhooks(client: unknown, limit = 20): Promise<number> {
  const admin = client as SupabaseClient;
  const { data: channels, error: channelError } = await admin
    .from("webhook_channels")
    .select("*")
    .eq("enabled", true);
  if (channelError) throw channelError;
  const { jobFeatureAllowed } = await import("@/lib/features.server");
  const teamsOn = await jobFeatureAllowed("teams_notifications");
  // Atomic claim (FOR UPDATE SKIP LOCKED + lease) so overlapping runs never double-post.
  const { data: rows, error } = await admin.rpc("webhook_claim_batch", { _limit: limit });
  if (error) throw error;
  const { data: cats } = await admin
    .from("radar_config")
    .select("value")
    .eq("key", "categories")
    .maybeSingle();
  const site = (process.env["SITE_URL"] || "https://radar.e20e.tools").replace(/\/$/, "");
  let processed = 0;
  rowLoop: for (const row of rows ?? []) {
    const matching = (channels as WebhookChannel[]).filter(
      (c) => matchesEvent(c, row.event as WebhookEvent) && channelReady(c, teamsOn),
    );
    const { data: deliveries, error: deliveryError } = await admin
      .from("webhook_deliveries")
      .select("*")
      .eq("queue_id", row.id);
    if (deliveryError) throw deliveryError;
    const states = new Map<string, DeliveryState>((deliveries ?? []).map((d) => [d.channel_id, d]));
    const categories = Array.isArray(cats?.value) ? cats.value : [];
    const quadrantName = (id: string) =>
      categories.find((c: { id: string }) => c.id === id)?.name ?? id;
    let payloadFor: (kind: WebhookKind) => unknown;
    if (isSummaryEvent(row.event)) {
      const card = summaryCardInput({ ...row, event: row.event }, site, quadrantName);
      payloadFor = (kind) => cardPayload(kind, card);
    } else {
      const { data: item } = row.item_id
        ? await admin.from("radar_items").select("data").eq("id", row.item_id).maybeSingle()
        : { data: null };
      const d = row.item_snapshot ?? item?.data ?? {};
      const move: RingMove = {
        name: d.name ?? row.item_id,
        quadrant: d.quadrant ? quadrantName(d.quadrant) : "",
        fromRing: row.from_ring,
        toRing: row.to_ring,
        reason: row.reason ?? "",
        champion: d.techChampion ?? "",
        url: `${site}/tech/${encodeURIComponent(row.item_id)}`,
      };
      payloadFor = (kind) =>
        kind === "teams"
          ? cardPayload("teams", ringMoveCardInput(row.event, move))
          : eventPayload(kind, row.event, move);
    }
    for (const channel of matching) {
      const previous = states.get(channel.id);
      const decision = deliveryDecision(previous);
      // A rate-limited or parked channel must not hold up the other channels or rows.
      if (decision === "wait" || decision === "done" || decision === "dead") continue;
      const url = channelUrl(channel);
      const result: Awaited<ReturnType<typeof postWebhook>> = url
        ? await postWebhook(channel.kind, url, payloadFor(channel.kind))
        : { ok: false, error: "missing_secret" };
      const attempts = (previous?.attempts ?? 0) + 1;
      const state = {
        status: result.ok ? "sent" : attempts >= MAX_DELIVERY_ATTEMPTS ? "dead" : "failed",
        attempts,
        last_error: result.error || null,
        sent_at: result.ok ? new Date().toISOString() : null,
        next_attempt_at: result.retryMs
          ? new Date(Date.now() + result.retryMs).toISOString()
          : null,
      };
      const { error: writeError } = await admin
        .from("webhook_deliveries")
        .upsert({ queue_id: row.id, channel_id: channel.id, ...state });
      if (writeError) throw writeError;
      states.set(channel.id, state);
      if (result.retryMs) continue rowLoop;
    }
    const decisions = matching.map((c) => deliveryDecision(states.get(c.id)));
    if (
      decisions.some((x) => x === "dead") &&
      decisions.every((x) => x === "done" || x === "dead")
    ) {
      // Park the row (excluded from claims) until an admin presses Retry.
      await admin
        .from("team_webhook_queue")
        .update({ last_error: "dead", claimed_until: null })
        .eq("id", row.id);
      continue;
    }
    if (decisions.every((x) => x === "done")) {
      const { error: finishError } = await admin
        .from("team_webhook_queue")
        .update({ sent_at: new Date().toISOString(), last_error: null, claimed_until: null })
        .eq("id", row.id);
      if (finishError) throw finishError;
      processed++;
    }
  }
  return processed;
}
