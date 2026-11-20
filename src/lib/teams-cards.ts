/**
 * English Microsoft Teams Adaptive Cards for queued channel
 * events. Inputs are public-safe facts only: never emails, comments, votes or private notes.
 */
import type { ItemEvent, RingMove, WebhookEvent, WebhookKind } from "./team-webhooks";

export interface CardFact {
  en: string;
  value: string;
}
export interface CardInput {
  titleEn: string;
  facts: CardFact[];
  url: string;
}

const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "—");
const ringPair = (r: string | null | undefined) => (r ? cap(r) : "—");
const clip = (s: unknown, n = 150) =>
  String(s ?? "")
    .replace(/\p{Cc}/gu, " ")
    .slice(0, n);

const OUTCOME: Record<string, string> = {
  approved: "Approved",
  rejected: "Rejected",
  changes_requested: "Changes requested",
  deferred: "Deferred",
  needs_info: "Changes requested",
};
const DECIDED_BY: Record<string, string> = {
  admin: "Administrator",
  committee: "Committee",
};
const pair = (m: Record<string, string>, k: unknown) => m[String(k ?? "")] ?? "—";

export function teamsCard(c: CardInput) {
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", size: "Large", weight: "Bolder", wrap: true, text: c.titleEn },
            {
              type: "FactSet",
              facts: c.facts.map((f) => ({ title: f.en, value: f.value || "—" })),
            },
          ],
          actions: [{ type: "Action.OpenUrl", title: "Open in Tech Radar", url: c.url }],
        },
      },
    ],
  };
}

/** Ring moves and radar changes (existing events) as an English card. */
export function ringMoveCardInput(event: ItemEvent, m: RingMove): CardInput {
  const en =
    event === "added"
      ? "added to the Tech Radar"
      : event === "removed"
        ? "removed from the Tech Radar"
        : event === "assessment_approved"
          ? "assessment approved"
          : "moved on the Tech Radar";
  return {
    titleEn: `${m.name} ${en}`,
    url: m.url,
    facts: [
      { en: "Technology", value: m.name },
      { en: "Quadrant", value: m.quadrant },
      {
        en: "Ring",
        value:
          event === "ring_move"
            ? `${ringPair(m.fromRing)} → ${ringPair(m.toRing)}`
            : ringPair(m.toRing),
      },
      ...(m.reason ? [{ en: "Reason", value: clip(m.reason, 500) }] : []),
    ],
  };
}

export const SUMMARY_EVENTS = [
  "committee_decision",
  "request_submitted",
  "request_decided",
  "evaluation_summary",
] as const satisfies readonly WebhookEvent[];
export type SummaryEvent = (typeof SUMMARY_EVENTS)[number];
export const isSummaryEvent = (e: string): e is SummaryEvent =>
  (SUMMARY_EVENTS as readonly string[]).includes(e);

export interface SummaryRow {
  event: SummaryEvent;
  item_id: string | null;
  request_id: string | null;
  from_ring: string | null;
  to_ring: string | null;
  summary: Record<string, unknown> | null;
}

/** Card for request, committee and evaluation events from the queue's public-safe summary. */
export function summaryCardInput(
  row: SummaryRow,
  site: string,
  quadrantName: (id: string) => string = (id) => id,
): CardInput {
  const s = row.summary ?? {};
  const name = clip(s["name"]) || "—";
  const ringChange =
    row.from_ring && row.to_ring
      ? `${ringPair(row.from_ring)} → ${ringPair(row.to_ring)}`
      : ringPair(row.to_ring);
  const itemUrl = row.item_id ? `${site}/tech/${encodeURIComponent(row.item_id)}` : `${site}/`;
  const requestUrl = row.request_id
    ? `${site}/requests/${encodeURIComponent(row.request_id)}`
    : `${site}/requests`;
  const quadrant = s["quadrant"] ? quadrantName(String(s["quadrant"])) : "";
  switch (row.event) {
    case "request_submitted":
      return {
        titleEn: `New technology request: ${name}`,
        url: requestUrl,
        facts: [
          { en: "Technology", value: name },
          {
            en: "Request",
            value: s["kind"] === "move" ? "Ring change" : "New technology",
          },
          { en: "Quadrant", value: quadrant },
          { en: "Requested ring", value: ringChange },
        ],
      };
    case "request_decided":
      return {
        titleEn: `Request decided: ${name} — ${OUTCOME[String(s["outcome"])] ?? "Decided"}`,
        url: requestUrl,
        facts: [
          { en: "Technology", value: name },
          { en: "Ring", value: ringChange },
          { en: "Outcome", value: pair(OUTCOME, s["outcome"]) },
          { en: "Decided by", value: pair(DECIDED_BY, s["decidedBy"]) },
        ],
      };
    case "committee_decision":
      return {
        titleEn: `Committee decision: ${name} — ${OUTCOME[String(s["outcome"])] ?? "Recorded"}`,
        url: itemUrl,
        facts: [
          { en: "Technology", value: name },
          { en: "Ring", value: ringChange },
          { en: "Outcome", value: pair(OUTCOME, s["outcome"]) },
          { en: "Decided by", value: pair(DECIDED_BY, "committee") },
        ],
      };
    case "evaluation_summary": {
      const n = Math.max(0, Math.floor(Number(s["items"]) || 0));
      const month = clip(s["month"], 7);
      return {
        titleEn: `Monthly evaluation reminder: ${n} technologies due for review`,
        url: `${site}/technologies`,
        facts: [
          { en: "Month", value: month },
          { en: "Technologies", value: String(n) },
        ],
      };
    }
  }
}

/** Slack keeps plain text; Teams gets the English Adaptive Card. */
export function cardPayload(kind: WebhookKind, c: CardInput) {
  if (kind === "teams") return teamsCard(c);
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const facts = c.facts.map((f) => `${f.en}: ${f.value || "—"}`).join("\n");
  return { text: `${esc(c.titleEn)}\n${esc(facts)}\n${c.url}` };
}
