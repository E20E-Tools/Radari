import { dohResolve, isPrivateAddress } from "@/lib/ai-endpoint";
import { deadline, raceAbort, readCappedText } from "@/lib/http-guard";

/**
 * Reads one technology's official documentation page for Archy's "Search" mode.
 * - https only, no credentials or ports in the address, public IP addresses only (DoH check per hop);
 * - at most 3 redirects, each to the same site (same host, or the host with/without "www.");
 * - one 10 s deadline for everything, 600 KB body cap, HTML or plain text only; no cookies sent.
 * The address comes from the technology's saved Documentation link (set by its editors or owner).
 * Residual DNS-rebinding risk is the same as the ADR viewer (docs/OUTBOUND-HTTP.md).
 */
export const DOCS_MAX_BYTES = 600_000;
export const DOCS_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

export type DocsFetchError =
  | "invalid_link"
  | "not_public"
  | "redirect_elsewhere"
  | "too_many_redirects"
  | "not_text"
  | "too_large"
  | "timeout"
  | "network"
  | `http_${number}`;

export function checkDocsUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (!u.hostname.includes(".") || /^[\d.]+$/.test(u.hostname) || u.hostname.includes(":"))
    return null;
  return u;
}

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
export const sameSite = (a: URL, b: URL) => bare(a.hostname) === bare(b.hostname);

export async function fetchDocsPage(
  raw: string,
  deps: { resolve?: typeof dohResolve; doFetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<
  { ok: true; text: string; url: string; title: string } | { ok: false; error: DocsFetchError }
> {
  const first = checkDocsUrl(raw);
  if (!first) return { ok: false, error: "invalid_link" };
  const d = deadline(deps.timeoutMs ?? DOCS_TIMEOUT_MS);
  let res: Response | undefined;
  try {
    let url = first;
    for (let hop = 0; ; hop++) {
      const ips = await raceAbort((deps.resolve ?? dohResolve)(url.hostname, d.signal), d.signal);
      if (!ips.length || ips.some(isPrivateAddress)) return { ok: false, error: "not_public" };
      res = await raceAbort(
        (deps.doFetch ?? fetch)(url.href, {
          headers: { Accept: "text/html, text/plain;q=0.9", "User-Agent": "TechRadar-Archy/1.0" },
          redirect: "manual",
          credentials: "omit",
          signal: d.signal,
        }),
        d.signal,
      );
      if (res.status >= 300 && res.status < 400) {
        if (hop >= MAX_REDIRECTS) return { ok: false, error: "too_many_redirects" };
        const loc = res.headers.get("location");
        void res.body?.cancel().catch(() => undefined);
        const next = loc ? checkDocsUrl(new URL(loc, url).href) : null;
        if (!next || !sameSite(first, next)) return { ok: false, error: "redirect_elsewhere" };
        url = next;
        continue;
      }
      if (!res.ok) return { ok: false, error: `http_${res.status}` };
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (!type.includes("text/html") && !type.includes("text/plain"))
        return { ok: false, error: "not_text" };
      const body = await readCappedText(res, DOCS_MAX_BYTES, d.signal);
      if (body === null) return { ok: false, error: "too_large" };
      const html = type.includes("text/html");
      return {
        ok: true,
        text: html ? htmlToText(body) : body.replace(/\s+\n/g, "\n").trim(),
        title: html ? pageTitle(body) : "",
        url: url.href,
      };
    }
  } catch {
    return { ok: false, error: d.signal.aborted ? "timeout" : "network" };
  } finally {
    d.clear();
    d.abort();
    const body = res?.body;
    if (body && !body.locked) void body.cancel().catch(() => undefined);
  }
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
};
const decode = (s: string) =>
  s.replace(/&(#\d+|#x[\da-f]+|[a-z]+\d*);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k in ENTITIES) return ENTITIES[k]!;
    if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16) || 32);
    if (k.startsWith("#")) return String.fromCodePoint(parseInt(k.slice(1), 10) || 32);
    return m;
  });

export function pageTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decode(m[1]!).replace(/\s+/g, " ").trim().slice(0, 200) : "";
}

/** Readable text of a page: scripts, styles, navigation and markup removed; headings kept on their own line. */
export function htmlToText(html: string): string {
  return decode(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(
        /<(script|style|noscript|svg|template|iframe|head|nav|footer)\b[\s\S]*?<\/\1>/gi,
        " ",
      )
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Finds the technology a question is about: the longest radar name (or id) it mentions. */
export function findTechnology<T extends { id: string; name: string }>(
  question: string,
  items: T[],
): T | undefined {
  const q = ` ${question.toLowerCase().replace(/[^\p{L}\p{N}.+#-]+/gu, " ")} `;
  const hits = items.filter((i) => {
    const n = i.name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}.+#-]+/gu, " ")
      .trim();
    return (n && q.includes(` ${n} `)) || q.includes(` ${i.id.toLowerCase()} `);
  });
  return hits.sort((a, b) => b.name.length - a.name.length)[0];
}
