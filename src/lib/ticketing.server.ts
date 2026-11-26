import type { SupabaseClient } from "@supabase/supabase-js";
import { deadline, OUTBOUND_TIMEOUTS, raceAbort, readCappedText } from "@/lib/http-guard";
import { siteUrl } from "@/lib/site-url";
import {
  azdoWorkItemBody,
  jiraIssueBody,
  parseCreated,
  parseStatus,
  ticketApi,
  ticketRetrySeconds,
  TICKET_SECRETS,
  type TicketProvider,
  type TicketRow,
  type TicketTarget,
} from "@/lib/ticketing";

/** Ticket API responses are small JSON documents; anything larger is refused. */
const MAX_RESPONSE_BYTES = 64_000;

export function ticketSecretsPresent(provider: TicketProvider | null): boolean {
  return !!provider && TICKET_SECRETS[provider].every((s) => Boolean(process.env[s]?.trim()));
}

/** Basic auth header from server env secrets; null when any secret is missing. */
function authHeader(provider: TicketProvider): string | null {
  if (!ticketSecretsPresent(provider)) return null;
  const pair =
    provider === "jira"
      ? `${process.env["TICKETING_JIRA_EMAIL"]!.trim()}:${process.env["TICKETING_JIRA_API_TOKEN"]!.trim()}`
      : `:${process.env["TICKETING_AZDO_PAT"]!.trim()}`;
  return `Basic ${btoa(pair)}`;
}

export interface CallResult {
  ok: boolean;
  status: number;
  error: string;
  body: unknown;
  retryAfter: string | null;
}

/**
 * One outbound call: end-to-end deadline (headers and body), redirects refused, body capped and
 * parsed as JSON. Remote bodies are never logged or stored (they may echo credentials).
 */
export async function ticketCall(
  url: string,
  init: { method: "GET" | "POST"; auth: string; body?: unknown; contentType?: string },
  doFetch: typeof fetch = fetch,
): Promise<CallResult> {
  const d = deadline(OUTBOUND_TIMEOUTS.webhook);
  try {
    const res = await raceAbort(
      doFetch(url, {
        method: init.method,
        headers: {
          Authorization: init.auth,
          Accept: "application/json",
          ...(init.body === undefined
            ? {}
            : { "Content-Type": init.contentType ?? "application/json" }),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        redirect: "manual",
        signal: d.signal,
      }),
      d.signal,
    );
    const retryAfter = res.headers.get("Retry-After");
    if (res.status >= 300 && res.status < 400) {
      void res.body?.cancel().catch(() => undefined);
      return { ok: false, status: res.status, error: "redirect_refused", body: null, retryAfter };
    }
    if (!res.ok) {
      void res.body?.cancel().catch(() => undefined);
      return { ok: false, status: res.status, error: `http_${res.status}`, body: null, retryAfter };
    }
    const text = await readCappedText(res, MAX_RESPONSE_BYTES, d.signal);
    if (text === null)
      return { ok: false, status: res.status, error: "too_large", body: null, retryAfter };
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      return { ok: false, status: res.status, error: "bad_json", body: null, retryAfter };
    }
    return { ok: true, status: res.status, error: "", body, retryAfter };
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    return {
      ok: false,
      status: 0,
      error: timeout ? "timeout" : "network",
      body: null,
      retryAfter: null,
    };
  } finally {
    d.clear();
  }
}

/** Read-only connection test (project lookup). Creates nothing. */
export async function testTicketTarget(
  t: TicketTarget,
  doFetch: typeof fetch = fetch,
): Promise<{ ok: boolean; error: string }> {
  const api = ticketApi(t);
  if (!api || !t.provider) return { ok: false, error: "incomplete_settings" };
  const auth = authHeader(t.provider);
  if (!auth) return { ok: false, error: "missing_secrets" };
  const r = await ticketCall(api.test, { method: "GET", auth }, doFetch);
  return { ok: r.ok, error: r.ok ? "" : r.error };
}

export async function createTicket(
  row: TicketRow,
  t: TicketTarget,
  site = siteUrl(),
  doFetch: typeof fetch = fetch,
): Promise<
  | { ok: true; key: string; url: string; status: string }
  | { ok: false; error: string; retryAfter: string | null }
> {
  const api = ticketApi(t);
  if (!api || !t.provider) return { ok: false, error: "incomplete_settings", retryAfter: null };
  const auth = authHeader(t.provider);
  if (!auth) return { ok: false, error: "missing_secrets", retryAfter: null };
  const r =
    t.provider === "jira"
      ? await ticketCall(
          api.create,
          { method: "POST", auth, body: jiraIssueBody(row, t, site) },
          doFetch,
        )
      : await ticketCall(
          api.create,
          {
            method: "POST",
            auth,
            body: azdoWorkItemBody(row, site),
            contentType: "application/json-patch+json",
          },
          doFetch,
        );
  if (!r.ok) return { ok: false, error: r.error, retryAfter: r.retryAfter };
  const created = parseCreated(t.provider, r.body);
  if (!created) return { ok: false, error: "bad_response", retryAfter: null };
  return { ok: true, key: created.key, url: api.browse(created.key), status: created.status };
}

type Connector = TicketTarget & {
  enabled: boolean;
  delivery_released: boolean;
  test_status: string;
};

/**
 * Scheduled delivery. The database claim returns nothing while delivery is held, the connector
 * is off/untested or the service is off, so this never posts before the owner's release.
 */
export async function flushTickets(
  client: unknown,
  limit = 10,
  doFetch: typeof fetch = fetch,
): Promise<{ sent: number; failed: number; refreshed: number }> {
  const admin = client as SupabaseClient;
  const out = { sent: 0, failed: 0, refreshed: 0 };
  const { data: conn, error: connError } = await admin
    .from("ticket_connector")
    .select("*")
    .eq("id", 1)
    .maybeSingle();
  if (connError) throw connError;
  const c = conn as Connector | null;
  if (!c?.enabled || !c.delivery_released || c.test_status !== "ok") return out;
  const { data: rows, error } = await admin.rpc("ticket_claim_batch", { _limit: limit });
  if (error) throw error;
  const site = siteUrl();
  for (const row of (rows ?? []) as (TicketRow & { attempts: number })[]) {
    const result = await createTicket(row, c, site, doFetch);
    const { error: writeError } = await admin.rpc("ticket_record_result", {
      _id: row.id,
      _ok: result.ok,
      _error: result.ok ? null : result.error,
      _key: result.ok ? result.key : null,
      _url: result.ok ? result.url : null,
      _status: result.ok ? result.status : null,
      _retry_seconds: result.ok ? null : ticketRetrySeconds(row.attempts, result.retryAfter),
    });
    if (writeError) throw writeError;
    if (result.ok) out.sent++;
    else out.failed++;
  }
  // Keep stored ticket status current for recently created tickets (read-only calls).
  const api = ticketApi(c);
  const auth = c.provider ? authHeader(c.provider) : null;
  if (!api || !auth || !c.provider) return out;
  const { data: due } = await admin.rpc("ticket_status_due", { _limit: 20 });
  for (const t of (due ?? []) as { id: number; provider: TicketProvider; ticket_key: string }[]) {
    const r = await ticketCall(api.status(t.ticket_key), { method: "GET", auth }, doFetch);
    const status = r.ok ? parseStatus(c.provider, r.body) : null;
    await admin.rpc("ticket_set_status", { _id: t.id, _status: status });
    if (status) out.refreshed++;
  }
  return out;
}
