import { dohResolve, isPrivateAddress } from "@/lib/ai-endpoint";
import { deadline, OUTBOUND_TIMEOUTS, raceAbort, readCappedText } from "@/lib/http-guard";

export const ADR_MAX_BYTES = 400_000;

/**
 * One end-to-end deadline covers DNS-over-HTTPS, connect, headers and the capped body read.
 * Redirects are refused; the 400 KB limit is preserved. Residual DNS-rebinding risk: Workers
 * cannot pin the checked address, so the host/repository allowlists remain the real control.
 */
export async function fetchAdrRaw(
  raw: string,
  token: string | undefined,
  deps: {
    resolve?: typeof dohResolve;
    doFetch?: typeof fetch;
    timeoutMs?: number;
  } = {},
): Promise<{ ok: true; markdown: string; source: string } | { ok: false; error: string }> {
  const d = deadline(deps.timeoutMs ?? OUTBOUND_TIMEOUTS.adr);
  let res: Response | undefined;
  try {
    const ips = await raceAbort(
      (deps.resolve ?? dohResolve)(new URL(raw).hostname, d.signal),
      d.signal,
    );
    if (!ips.length || ips.some(isPrivateAddress)) return { ok: false, error: "not_approved" };
    const headers: Record<string, string> = { Accept: "text/plain, text/markdown" };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    res = await raceAbort(
      (deps.doFetch ?? fetch)(raw, { headers, redirect: "manual", signal: d.signal }),
      d.signal,
    );
    if (res.status >= 300 && res.status < 400) return { ok: false, error: "redirect" };
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    const text = await readCappedText(res, ADR_MAX_BYTES, d.signal);
    if (text === null) return { ok: false, error: "too_large" };
    return { ok: true, markdown: text, source: raw };
  } catch {
    return { ok: false, error: d.signal.aborted ? "timeout" : "network" };
  } finally {
    d.clear();
    d.abort();
    const body = res?.body;
    if (body && !body.locked) void body.cancel().catch(() => undefined);
  }
}
