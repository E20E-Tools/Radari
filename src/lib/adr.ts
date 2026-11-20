/** Pure ADR helpers: approved-source URL rules and decision status/date parsing. */
import { parseIp } from "./ip-address";

export const ADR_HOSTS = ["raw.githubusercontent.com", "github.com", "gitlab.com"] as const;

export type AdrStatus =
  "proposed" | "accepted" | "superseded" | "deprecated" | "rejected" | "unknown";

/** Returns the raw-file URL for an approved repository link, or null when the source isn't approved. */
export function toRawAdrUrl(input: string, extraHosts: string[] = []): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (u.search || /\.\.|%2e|%2f|%5c/i.test(input) || u.pathname.includes("\\")) return null;
  const host = u.hostname.toLowerCase();
  // IP-literal hosts are never approved sources, even if listed in ADR_ALLOWED_HOSTS.
  if (parseIp(host)) return null;
  const allowed = [...ADR_HOSTS, ...extraHosts.map((h) => h.trim().toLowerCase()).filter(Boolean)];
  if (!allowed.includes(host)) return null;
  if (!/\.(md|markdown|txt)$/i.test(u.pathname)) return null;
  u.hash = "";
  if (host === "github.com") {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/);
    if (!m) return null;
    return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  if (host === "gitlab.com") {
    if (u.pathname.includes("/-/raw/")) return u.toString();
    if (!u.pathname.includes("/-/blob/")) return null;
    u.pathname = u.pathname.replace("/-/blob/", "/-/raw/");
    return u.toString();
  }
  return u.toString();
}

export interface AdrRepoRule {
  repo: string;
  prefix: string;
}

/** Parses ADR_ALLOWED_REPOS: "owner/repo" or "owner/repo:path/prefix/", comma-separated. */
export function parseAllowedRepos(env: string | undefined | null): AdrRepoRule[] {
  return String(env ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const [repo = "", prefix = ""] = x.split(":");
      return {
        repo: repo.toLowerCase().replace(/^\/+|\/+$/g, ""),
        prefix: prefix.replace(/^\/+/, ""),
      };
    })
    .filter((r) => /^[\w.-]+(\/[\w.-]+)+$/.test(r.repo) && !r.prefix.includes(".."));
}

/** Splits a raw GitHub/GitLab URL into "owner/repo" and the file path after the ref; null for other hosts. */
export function repoOfRawUrl(rawUrl: string): { repo: string; path: string } | null {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    return null;
  }
  const parts = u.pathname.split("/").filter(Boolean);
  if (u.hostname === "raw.githubusercontent.com") {
    if (parts.length < 4) return null;
    return { repo: `${parts[0]}/${parts[1]}`.toLowerCase(), path: parts.slice(3).join("/") };
  }
  if (u.hostname === "gitlab.com") {
    const i = parts.indexOf("-");
    if (i < 2 || parts[i + 1] !== "raw" || parts.length < i + 4) return null;
    return { repo: parts.slice(0, i).join("/").toLowerCase(), path: parts.slice(i + 3).join("/") };
  }
  return null;
}

/** True when the raw URL is in an allowed repository (and under its path prefix, if one is set). */
export function isAllowedAdrRepo(rawUrl: string, list: AdrRepoRule[]): boolean {
  const r = repoOfRawUrl(rawUrl);
  if (!r) return false;
  return list.some((x) => x.repo === r.repo && r.path.startsWith(x.prefix));
}

/** Source decision: code-host URLs must match the repo list when one is set; the token only goes to matching repos. */
export function adrAccess(
  rawUrl: string,
  list: AdrRepoRule[],
): { allowed: boolean; sendToken: boolean } {
  const codeHost = repoOfRawUrl(rawUrl) !== null;
  if (!codeHost) return { allowed: true, sendToken: false };
  if (!list.length) return { allowed: true, sendToken: false };
  const ok = isAllowedAdrRepo(rawUrl, list);
  return { allowed: ok, sendToken: ok && rawUrl.startsWith("https://raw.githubusercontent.com/") };
}

const STATUS_WORDS: [RegExp, AdrStatus][] = [
  [/supersed/i, "superseded"],
  [/deprecat/i, "deprecated"],
  [/reject/i, "rejected"],
  [/accept|approv/i, "accepted"],
  [/propos|draft/i, "proposed"],
];

function classify(text: string): AdrStatus {
  for (const [re, s] of STATUS_WORDS) if (re.test(text)) return s;
  return "unknown";
}

/** Reads "Status: X" / a "## Status" section and "Date: YYYY-MM-DD" from an ADR. */
export function parseAdrMeta(md: string): {
  status: AdrStatus;
  date: string | null;
  title: string | null;
} {
  const lines = md.split(/\r?\n/);
  let status: AdrStatus = "unknown";
  let date: string | null = null;
  const title =
    lines
      .find((l) => /^#\s+/.test(l))
      ?.replace(/^#\s+/, "")
      .trim() ?? null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!.replace(/[*_]/g, "").trim();
    const inline = l.match(/^[-\s]*status\s*[:：]\s*(.+)$/i);
    if (inline && status === "unknown") status = classify(inline[1]!);
    if (/^#{1,4}\s*status\s*$/i.test(l) && status === "unknown") {
      const next = lines.slice(i + 1).find((x) => x.trim());
      if (next) status = classify(next);
    }
    const d = l.match(/^[-\s]*(?:date|decided|accepted on)\s*[:：]\s*(\d{4}-\d{2}-\d{2})/i);
    if (d && !date) date = d[1]!;
  }
  if (!date) date = md.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1] ?? null;
  return { status, date, title };
}
