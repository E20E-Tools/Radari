import { dohResolve, isPrivateAddress } from "@/lib/ai-endpoint";
import { deadline, raceAbort, readCappedText } from "@/lib/http-guard";

export const COMPARISON_TIMEOUT_MS = 10_000;

const MESSAGES: Record<string, string> = {
  not_approved: "That address does not point to a public site.",
  redirect: "The radar site answered with a redirect; use the final address.",
  too_large: "The export is larger than 5 MB.",
  timeout: "The radar site did not answer within 10 seconds.",
  network: "The radar site could not be reached.",
  not_json: "The address did not return JSON.",
};

/**
 * One end-to-end deadline covers DNS-over-HTTPS, connect, headers and the capped body read.
 * Redirects are refused and no credentials are sent. Residual DNS-rebinding risk is documented in
 * docs/OUTBOUND-HTTP.md: the exact host allowlist is the real control.
 */
export async function fetchRadarExport(
  raw: string,
  maxBytes: number,
  deps: { resolve?: typeof dohResolve; doFetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<{ ok: true; text: string } | { ok: false; error: string; code: string }> {
  const d = deadline(deps.timeoutMs ?? COMPARISON_TIMEOUT_MS);
  let res: Response | undefined;
  const fail = (code: string) => ({
    ok: false as const,
    code,
    error: MESSAGES[code] ?? `The radar site answered with an error (${code}).`,
  });
  try {
    const ips = await raceAbort(
      (deps.resolve ?? dohResolve)(new URL(raw).hostname, d.signal),
      d.signal,
    );
    if (!ips.length || ips.some(isPrivateAddress)) return fail("not_approved");
    res = await raceAbort(
      (deps.doFetch ?? fetch)(raw, {
        headers: { Accept: "application/json" },
        redirect: "manual",
        credentials: "omit",
        signal: d.signal,
      }),
      d.signal,
    );
    if (res.status >= 300 && res.status < 400) return fail("redirect");
    if (!res.ok) return fail(`http_${res.status}`);
    const type = res.headers.get("content-type") ?? "";
    if (type && !/json/i.test(type)) return fail("not_json");
    const text = await readCappedText(res, maxBytes, d.signal);
    if (text === null) return fail("too_large");
    return { ok: true, text };
  } catch {
    return fail(d.signal.aborted ? "timeout" : "network");
  } finally {
    d.clear();
    d.abort();
    const body = res?.body;
    if (body && !body.locked) void body.cancel().catch(() => undefined);
  }
}
