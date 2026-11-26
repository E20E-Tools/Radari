/**
 * Chat bot for Slack (slash command) and Microsoft Teams (outgoing webhook): "/radar kubernetes".
 * Answers only from the published projection `radar_items_public` (ring, quadrant, guidance,
 * alternative, link). Requests must carry a valid platform signature; see docs/CHAT-BOT.md.
 */

/** Signed requests older/newer than this are refused (replay window). */
export const CHAT_MAX_SKEW_SECONDS = 300;
export const CHAT_BODY_LIMIT = { slack: 8_192, teams: 32_768 } as const;
/** Per user and per workspace/tenant, per minute (database window, fail closed). */
export const CHAT_RATE = { user: 10, workspace: 120 } as const;
export const CHAT_SECRETS = {
  slack: "SLACK_SIGNING_SECRET",
  teams: "TEAMS_OUTGOING_WEBHOOK_SECRET",
} as const;

const enc = new TextEncoder();

function hexBytes(hex: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function base64Bytes(b64: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) return null;
  try {
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
async function hmacVerify(key: Uint8Array, signature: Uint8Array, data: string) {
  const k = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  // subtle.verify compares in constant time.
  return crypto.subtle.verify("HMAC", k, signature as BufferSource, enc.encode(data));
}

export type VerifyResult = { ok: true } | { ok: false; code: "bad_signature" | "stale" };

/** Slack v0 signature: HMAC-SHA256(signing secret, `v0:<timestamp>:<raw body>`). */
export async function verifySlack(
  headers: Headers,
  body: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<VerifyResult> {
  const ts = headers.get("x-slack-request-timestamp") ?? "";
  const sig = headers.get("x-slack-signature") ?? "";
  if (!/^\d{1,12}$/.test(ts) || !sig.startsWith("v0=")) return { ok: false, code: "bad_signature" };
  if (Math.abs(nowSeconds - Number(ts)) > CHAT_MAX_SKEW_SECONDS)
    return { ok: false, code: "stale" };
  const bytes = hexBytes(sig.slice(3));
  if (!bytes || bytes.length !== 32 || !secret) return { ok: false, code: "bad_signature" };
  return (await hmacVerify(enc.encode(secret), bytes, `v0:${ts}:${body}`))
    ? { ok: true }
    : { ok: false, code: "bad_signature" };
}

/**
 * Teams outgoing webhook: `Authorization: HMAC <base64>` = HMAC-SHA256(base64-decoded security
 * token, raw body). The activity timestamp must be recent (Teams signs no timestamp header).
 */
export async function verifyTeams(
  headers: Headers,
  body: string,
  secret: string,
  nowMs = Date.now(),
): Promise<VerifyResult> {
  const m = /^HMAC ([A-Za-z0-9+/]+={0,2})$/.exec(headers.get("authorization") ?? "");
  const sig = m ? base64Bytes(m[1]!) : null;
  const key = base64Bytes(secret.trim());
  if (!sig || sig.length !== 32 || !key || key.length < 16)
    return { ok: false, code: "bad_signature" };
  if (!(await hmacVerify(key, sig, body))) return { ok: false, code: "bad_signature" };
  let at = NaN;
  try {
    at = Date.parse(String((JSON.parse(body) as { timestamp?: unknown }).timestamp ?? ""));
  } catch {
    /* unparseable body: stale */
  }
  return Number.isFinite(at) && Math.abs(nowMs - at) <= CHAT_MAX_SKEW_SECONDS * 1000
    ? { ok: true }
    : { ok: false, code: "stale" };
}

/** Normalises the user's text: drops Teams mentions/markup, keeps a short, filter-safe query. */
export function parseQuery(raw: string): { kind: "help" } | { kind: "search"; query: string } {
  const text = raw
    .replace(/<at>[^<]*<\/at>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/^\s*\/?radar\b/i, " ")
    .normalize("NFKC");
  // Only characters that appear in technology names; nothing PostgREST treats as syntax.
  const query = text
    .replace(/[^\p{L}\p{N} .+#/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  if (!query || /^(help|\?)$/i.test(query)) return { kind: "help" };
  return { kind: "search", query };
}

/** Fields read from `radar_items_public`; nothing else is ever selected or shown. */
export interface PublicTech {
  id: string;
  name: string;
  quadrant: string;
  ring: string;
  description: string;
  rationale: string;
  whenToUse: string;
  whenNotToUse: string;
  recommendedAlternative: string;
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
export function toPublicTech(row: { id: unknown; data: unknown }): PublicTech | null {
  const d = (row.data && typeof row.data === "object" ? row.data : {}) as Record<string, unknown>;
  const id = str(row.id);
  const name = str(d["name"]);
  if (!id || !name) return null;
  return {
    id,
    name,
    quadrant: str(d["quadrant"]),
    ring: ["adopt", "trial", "assess", "hold"].includes(str(d["ring"])) ? str(d["ring"]) : "",
    description: str(d["description"]),
    rationale: str(d["rationale"]),
    whenToUse: str(d["whenToUse"]),
    whenNotToUse: str(d["whenNotToUse"]),
    recommendedAlternative: str(d["recommendedAlternative"]),
  };
}

/** Exact name/id first, then names starting with the query, then the rest; shorter names first. */
export function rankMatches(items: PublicTech[], query: string): PublicTech[] {
  const q = query.toLowerCase();
  const score = (t: PublicTech) => {
    const n = t.name.toLowerCase();
    if (n === q || t.id.toLowerCase() === q) return 0;
    if (n.startsWith(q)) return 1;
    return n.includes(q) ? 2 : 3;
  };
  return items
    .filter((t) => score(t) < 3)
    .sort(
      (a, b) =>
        score(a) - score(b) || a.name.length - b.name.length || a.name.localeCompare(b.name),
    );
}

const RING_LABEL: Record<string, string> = {
  adopt: "Adopt",
  trial: "Trial",
  assess: "Assess",
  hold: "Hold",
};
const cut = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export interface ChatAnswer {
  title: string;
  facts: [string, string][];
  url: string;
  others: string[];
}

export const HELP_TEXT =
  "Type /radar followed by a technology name, for example: /radar kubernetes. Answers come from the public Tech Radar only.";

export function buildAnswer(
  query: string,
  matches: PublicTech[],
  quadrantName: (id: string) => string,
  site: string,
): ChatAnswer | null {
  const best = matches[0];
  if (!best) return null;
  const guidance = [
    best.whenToUse && `Use when: ${cut(best.whenToUse, 300)}`,
    best.whenNotToUse && `Avoid when: ${cut(best.whenNotToUse, 300)}`,
  ].filter(Boolean) as string[];
  const facts: [string, string][] = [
    ["Ring", RING_LABEL[best.ring] ?? "Not set"],
    ["Quadrant", quadrantName(best.quadrant) || "—"],
    [
      "Guidance",
      guidance.length
        ? guidance.join("\n")
        : cut(best.rationale || best.description, 400) || "No guidance published yet.",
    ],
  ];
  if (best.recommendedAlternative)
    facts.push(["Alternative", cut(best.recommendedAlternative, 200)]);
  return {
    title: best.name,
    facts,
    url: `${site}/tech/${encodeURIComponent(best.id)}`,
    others: matches
      .slice(1, 4)
      .map((m) => m.name)
      .filter((n) => n.toLowerCase() !== query.toLowerCase()),
  };
}

export const notFoundText = (query: string) =>
  `No technology on the public Tech Radar matches “${cut(query, 60)}”.`;
export const RATE_LIMITED_TEXT = "Too many radar lookups right now. Please try again in a minute.";
export const UNAVAILABLE_TEXT =
  "The Tech Radar is temporarily unavailable. Please try again later.";

const slackEscape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Ephemeral reply: only the person who asked sees it. */
export function slackReply(answer: ChatAnswer | string) {
  if (typeof answer === "string") return { response_type: "ephemeral", text: slackEscape(answer) };
  const fields = answer.facts.map(([k, v]) => `*${k}*\n${slackEscape(v)}`);
  const text = `${slackEscape(answer.title)}: ${slackEscape(answer.facts[0]![1])}`;
  return {
    response_type: "ephemeral",
    text,
    blocks: [
      { type: "header", text: { type: "plain_text", text: slackEscape(cut(answer.title, 150)) } },
      ...fields.map((f) => ({ type: "section", text: { type: "mrkdwn", text: f } })),
      ...(answer.others.length
        ? [
            {
              type: "context",
              elements: [
                {
                  type: "mrkdwn",
                  text: `Also matching: ${answer.others.map(slackEscape).join(", ")}`,
                },
              ],
            },
          ]
        : []),
      {
        type: "actions",
        elements: [
          {
            type: "button",
            text: { type: "plain_text", text: "Open on the radar" },
            url: answer.url,
          },
        ],
      },
    ],
  };
}

/** Teams TextBlocks render a Markdown subset; neutralise link/emphasis syntax from data. */
const teamsText = (s: string) => s.replace(/([\\[\]()*_`~>#])/g, "\\$1");

export function teamsReply(answer: ChatAnswer | string) {
  if (typeof answer === "string") return { type: "message", text: teamsText(answer) };
  return {
    type: "message",
    text: `${teamsText(answer.title)}: ${teamsText(answer.facts[0]![1])}`,
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            {
              type: "TextBlock",
              size: "Large",
              weight: "Bolder",
              wrap: true,
              text: teamsText(answer.title),
            },
            {
              type: "FactSet",
              facts: answer.facts.map(([title, value]) => ({ title, value: teamsText(value) })),
            },
            ...(answer.others.length
              ? [
                  {
                    type: "TextBlock",
                    wrap: true,
                    isSubtle: true,
                    text: `Also matching: ${answer.others.map(teamsText).join(", ")}`,
                  },
                ]
              : []),
          ],
          actions: [{ type: "Action.OpenUrl", title: "Open on the radar", url: answer.url }],
        },
      },
    ],
  };
}
