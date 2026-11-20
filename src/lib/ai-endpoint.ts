import { log } from "./logger";
import { isGlobalAddress } from "./ip-address";
import {
  DeadlineError,
  OUTBOUND_TIMEOUTS,
  deadline,
  raceAbort,
  readCappedText,
} from "@/lib/http-guard";
/** Outbound AI requests may only reach these exact HTTPS origins + path prefixes (they receive the bearer key). */
export const AI_PROVIDERS = [
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "openai", label: "OpenAI (ChatGPT)", baseUrl: "https://api.openai.com/v1" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1" },
  { id: "mistral", label: "Mistral", baseUrl: "https://api.mistral.ai/v1" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1" },
  { id: "together", label: "Together AI", baseUrl: "https://api.together.xyz/v1" },
] as const;

export type EndpointError =
  | "invalid_url"
  | "not_https"
  | "userinfo"
  | "port"
  | "not_allowlisted"
  | "private_address"
  | "dns_failed"
  | "redirect";

/** Returns the canonical allowlisted base URL, or an error code. Pure — no network. */
export function checkProviderUrl(
  input: string,
): { ok: true; baseUrl: string; host: string } | { ok: false; error: EndpointError } {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return { ok: false, error: "invalid_url" };
  }
  if (u.protocol !== "https:") return { ok: false, error: "not_https" };
  if (u.username || u.password) return { ok: false, error: "userinfo" };
  if (u.port) return { ok: false, error: "port" };
  if (u.search || u.hash) return { ok: false, error: "invalid_url" };
  const path = u.pathname.replace(/\/+$/, "");
  const match = AI_PROVIDERS.find((p) => {
    const b = new URL(p.baseUrl);
    return b.hostname === u.hostname.toLowerCase() && b.pathname === path;
  });
  if (!match) return { ok: false, error: "not_allowlisted" };
  return { ok: true, baseUrl: match.baseUrl, host: new URL(match.baseUrl).hostname };
}

/**
 * True for anything that is not a globally routable unicast IP literal: loopback, private, link-local,
 * CGNAT, multicast, documentation, reserved, IPv4-mapped/NAT64 forms of those, local-use NAT64, and
 * unparseable input. Uses the strict parser in `ip-address.ts`.
 */
export function isPrivateAddress(ip: string): boolean {
  return !isGlobalAddress(ip);
}

type Resolver = (host: string, signal?: AbortSignal) => Promise<string[]>;

/** DNS-over-HTTPS servers, tried in order (the hosted server cannot always reach the first one). */
export const DOH_SERVERS = ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"];

/**
 * DNS-over-HTTPS lookup (A + AAAA); Workers have no raw DNS API.
 * Falls back across DoH servers and record types; fails only when no server returns any address.
 */
export function makeDohResolver(doFetch: typeof fetch = fetch, servers = DOH_SERVERS): Resolver {
  return async (host, signal) => {
    const notes: string[] = [];
    for (const server of servers) {
      const out: string[] = [];
      let answered = false;
      const tag = new URL(server).hostname;
      for (const type of ["A", "AAAA"]) {
        // The caller's deadline ends the whole lookup; each query also has its own short cap.
        if (signal?.aborted) throw signal.reason ?? new DeadlineError("aborted");
        const q = deadline(OUTBOUND_TIMEOUTS.dohQuery, signal);
        try {
          const r = await raceAbort(
            doFetch(`${server}?name=${encodeURIComponent(host)}&type=${type}`, {
              headers: { accept: "application/dns-json" },
              redirect: "manual",
              signal: q.signal,
            }),
            q.signal,
          );
          const text = await readCappedText(r, DOH_MAX_BYTES, q.signal);
          if (!r.ok) {
            const body = (text ?? "").replace(/\s+/g, " ").slice(0, 60);
            notes.push(`${tag} ${type} http_${r.status}${body ? ` ${body}` : ""}`);
            continue;
          }
          if (text === null) {
            notes.push(`${tag} ${type} too_large`);
            continue;
          }
          const j = parseDohJson(text);
          if (!j) {
            notes.push(`${tag} ${type} bad_json`);
            continue;
          }
          if (j.Status !== undefined && j.Status !== 0) {
            notes.push(`${tag} ${type} dns_status_${j.Status}`);
            continue;
          }
          answered = true;
          for (const a of j.Answer) if (a.type === 1 || a.type === 28) out.push(a.data);
        } catch (e) {
          if (signal?.aborted) throw signal.reason ?? e;
          notes.push(
            `${tag} ${type} ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`.slice(
              0,
              120,
            ),
          );
        } finally {
          q.clear();
        }
      }
      if (answered && out.length) return out;
      if (answered) notes.push(`${tag} no_addresses`);
    }
    throw new DnsLookupError(notes);
  };
}

const DOH_MAX_BYTES = 64_000;

/** Runtime check of the DoH JSON shape; anything unexpected is treated as no answer. */
function parseDohJson(
  text: string,
): { Status?: number | undefined; Answer: { type: number; data: string }[] } | null {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object") return null;
  const o = j as Record<string, unknown>;
  if (o["Status"] !== undefined && typeof o["Status"] !== "number") return null;
  const ans = Array.isArray(o["Answer"]) ? o["Answer"] : [];
  const Answer = ans.filter(
    (a): a is { type: number; data: string } =>
      !!a &&
      typeof a === "object" &&
      typeof (a as { type?: unknown }).type === "number" &&
      typeof (a as { data?: unknown }).data === "string",
  );
  return { Status: o["Status"] as number | undefined, Answer };
}

/** Carries one note per failed DoH attempt so the real cause can be logged. */
export class DnsLookupError extends Error {
  constructor(public notes: string[]) {
    super(`dns: ${notes.join(" | ")}`);
  }
}

export const dohResolve: Resolver = (host, signal) => makeDohResolver()(host, signal);

/**
 * Validates the URL, checks every resolved address is public, then fetches without following redirects.
 *
 * Residual risk (DNS rebinding): Cloudflare Workers `fetch` resolves the hostname itself and offers no
 * way to pin the connection to the address checked here, so a hostile DNS server could answer
 * differently between the check and the connection. The DoH check is defence in depth only; the real
 * controls are the strict HTTPS host allowlist in `checkProviderUrl`, refusing redirects, and keeping
 * provider URLs admin-only. Do not describe the DNS check as eliminating rebinding.
 */
export async function safeProviderFetch(
  baseUrl: string,
  path: string,
  init: RequestInit,
  resolve: Resolver = dohResolve,
  doFetch: typeof fetch = fetch,
): Promise<Response> {
  const c = checkProviderUrl(baseUrl);
  if (!c.ok) throw new EndpointRefused(c.error);
  let ips: string[];
  try {
    ips = await raceAbort(resolve(c.host, init.signal ?? undefined), init.signal);
  } catch (e) {
    // A fired deadline is a timeout, not a DNS refusal.
    if (init.signal?.aborted) throw e;
    const detail = e instanceof DnsLookupError ? e.notes.join(" | ") : String(e);
    log.warn("ai_endpoint_dns_failed", { host: c.host, detail });
    throw new EndpointRefused("dns_failed", detail);
  }
  if (!ips.length) throw new EndpointRefused("dns_failed", "empty");
  if (ips.some(isPrivateAddress)) throw new EndpointRefused("private_address", ips.join(","));
  // Workers reject redirect:"error"; "manual" returns the 3xx unfollowed, which we refuse.
  const res = await raceAbort(
    doFetch(`${c.baseUrl}${path}`, { ...init, redirect: "manual" }),
    init.signal,
  );
  if (res.status >= 300 && res.status < 400) {
    void res.body?.cancel();
    throw new EndpointRefused("redirect", String(res.status));
  }
  return res;
}

export class EndpointRefused extends Error {
  constructor(
    public code: EndpointError,
    public detail = "",
  ) {
    super(`AI endpoint refused: ${code}`);
  }
}

export function maskKey(last4: string, has: boolean): string {
  return has ? `••••${last4 || "····"}` : "";
}

/**
 * Free, read-only model listing (GET /models) on an allowlisted provider. It never sends a prompt,
 * so it needs no budget hold; the path is fixed so this cannot become a billable call.
 */
export async function listProviderModels(
  baseUrl: string,
  apiKey: string,
  timeoutMs = 8000,
): Promise<{ ok: true; data: { id: string; created?: number }[] } | { ok: false; status: number }> {
  const res = await safeProviderFetch(baseUrl, "/models", {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    void res.body?.cancel();
    return { ok: false, status: res.status };
  }
  const body = (await res.json()) as { data?: unknown };
  const data = Array.isArray(body.data)
    ? body.data.filter(
        (m): m is { id: string; created?: number } =>
          !!m && typeof (m as { id?: unknown }).id === "string",
      )
    : [];
  return { ok: true, data };
}
