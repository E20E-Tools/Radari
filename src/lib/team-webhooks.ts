import { teamsCard } from "./teams-cards";
import { siteUrl } from "@/lib/site-url";
/** Pure helpers for Slack / Microsoft Teams channel webhooks: URL rules and ring-move cards. */

export type WebhookKind = "slack" | "teams";

const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
/** Teams incoming webhooks (*.webhook.office.com/webhookb2/…) and Workflows / Power Automate URLs. */
const TEAMS_HOSTS: { host: RegExp; path: RegExp }[] = [
  { host: new RegExp(`^${LABEL}\\.webhook\\.office\\.com$`), path: /^\/webhookb2\// },
  { host: new RegExp(`^(?:${LABEL}\\.){1,2}logic\\.azure\\.com$`), path: /^\/workflows\// },
  { host: new RegExp(`^(?:${LABEL}\\.){1,4}powerplatform\\.com$`), path: /^\/[^/]/ },
];

/** Only real Slack / Teams (incl. Power Automate workflow) webhook endpoints are accepted. */
export function isValidWebhookUrl(kind: WebhookKind, input: string): boolean {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash) return false;
  const h = u.hostname.toLowerCase();
  if (kind === "slack") return h === "hooks.slack.com" && u.pathname.startsWith("/services/");
  return TEAMS_HOSTS.some((t) => t.host.test(h) && t.path.test(u.pathname));
}

/** Teams URLs live only in server env secrets with this name pattern; the database stores the name. */
export const TEAMS_SECRET_DEFAULT = "TEAMS_WEBHOOK_URL";
export const isValidSecretName = (name: string) =>
  /^TEAMS_WEBHOOK_URL(_[A-Z0-9]{1,20})?$/.test(name);

export function maskUrl(url: string): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    return `${u.host}/…${url.slice(-4)}`;
  } catch {
    return "…";
  }
}

export interface RingMove {
  name: string;
  quadrant: string;
  fromRing: string | null;
  toRing: string;
  reason: string;
  champion: string;
  url: string;
}

const cap = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "—");
const slackEscape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function slackRingMove(m: RingMove) {
  m = {
    ...m,
    name: slackEscape(m.name),
    quadrant: slackEscape(m.quadrant),
    fromRing: m.fromRing === null ? null : slackEscape(m.fromRing),
    toRing: slackEscape(m.toRing),
    reason: slackEscape(m.reason),
    champion: slackEscape(m.champion),
  };
  const head = m.toRing === "hold" ? "⛔" : m.toRing === "adopt" ? "✅" : "🔄";
  return {
    text: `${head} ${m.name}: ${cap(m.fromRing)} → ${cap(m.toRing)}`,
    blocks: [
      {
        type: "header",
        text: { type: "plain_text", text: `${head} ${m.name} moved on the Tech Radar` },
      },
      {
        type: "section",
        fields: [
          { type: "mrkdwn", text: `*Quadrant*\n${m.quadrant || "—"}` },
          { type: "mrkdwn", text: `*Move*\n${cap(m.fromRing)} → *${cap(m.toRing)}*` },
          { type: "mrkdwn", text: `*Tech champion*\n${m.champion || "Not set"}` },
        ],
      },
      { type: "section", text: { type: "mrkdwn", text: `*Reason*\n${m.reason || "Not given"}` } },
      {
        type: "actions",
        elements: [
          { type: "button", text: { type: "plain_text", text: "Open on the radar" }, url: m.url },
        ],
      },
    ],
  };
}

export function teamsRingMove(m: RingMove) {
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
            {
              type: "TextBlock",
              size: "Large",
              weight: "Bolder",
              wrap: true,
              text: `${m.name} moved on the Tech Radar`,
            },
            {
              type: "FactSet",
              facts: [
                { title: "Quadrant", value: m.quadrant || "—" },
                { title: "Move", value: `${cap(m.fromRing)} → ${cap(m.toRing)}` },
                { title: "Tech champion", value: m.champion || "Not set" },
              ],
            },
            { type: "TextBlock", weight: "Bolder", text: "Reason" },
            { type: "TextBlock", wrap: true, text: m.reason || "Not given" },
          ],
          actions: [{ type: "Action.OpenUrl", title: "Open on the radar", url: m.url }],
        },
      },
    ],
  };
}

export function testPayload(kind: WebhookKind, site = siteUrl()) {
  const text = "✅ Tech Radar test ping — webhook connection verified.";
  if (kind === "slack") return { text };
  return teamsCard({
    titleEn: "✅ Tech Radar test message — connection verified",
    facts: [],
    url: site,
  });
}

export const webhookEvents = [
  "ring_move",
  "added",
  "removed",
  "assessment_approved",
  "committee_decision",
  "request_submitted",
  "request_decided",
  "evaluation_summary",
] as const;
export type WebhookEvent = (typeof webhookEvents)[number];
/** Radar item events (the card is built from the item); the rest carry a public-safe summary. */
export const itemEvents = ["ring_move", "added", "removed", "assessment_approved"] as const;
export type ItemEvent = (typeof itemEvents)[number];
export interface WebhookChannel {
  id: string;
  name: string;
  kind: WebhookKind;
  url: string;
  events: WebhookEvent[];
  enabled: boolean;
  tested_at: string | null;
  url_secret?: string | null;
  test_status?: "untested" | "ok" | "failed";
  last_test_at?: string | null;
}
export interface DeliveryState {
  status: string;
  attempts: number;
  next_attempt_at?: string | null;
}
export function matchesEvent(
  channel: Pick<WebhookChannel, "enabled" | "events">,
  event: WebhookEvent,
) {
  return channel.enabled && channel.events.includes(event);
}
/** Teams channels deliver only after a passing test and while the Teams service switch is on. */
export function channelReady(
  channel: Pick<WebhookChannel, "enabled" | "kind" | "test_status">,
  teamsOn: boolean,
) {
  return channel.enabled && (channel.kind !== "teams" || (teamsOn && channel.test_status === "ok"));
}
/** After this many failed attempts a delivery is parked as "dead" until an admin retries it. */
export const MAX_DELIVERY_ATTEMPTS = 5;

/** Debounces calls (trailing edge) so bursts of events trigger one run. */
export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const d = (...a: A) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = undefined;
      fn(...a);
    }, ms);
  };
  d.cancel = () => t && clearTimeout(t);
  return d;
}

export function deliveryDecision(
  delivery?: DeliveryState,
  now = Date.now(),
): "send" | "done" | "wait" | "dead" {
  if (delivery?.status === "sent") return "done";
  if (delivery?.status === "dead" || (delivery?.attempts ?? 0) >= MAX_DELIVERY_ATTEMPTS)
    return "dead";
  if (delivery?.next_attempt_at && Date.parse(delivery.next_attempt_at) > now) return "wait";
  return "send";
}
export function retryAfterMs(value: string | null, now = Date.now()): number {
  if (!value) return 60_000;
  const seconds = Number(value);
  return Math.max(
    1000,
    Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now || 60_000,
  );
}
export function eventPayload(kind: WebhookKind, event: ItemEvent, move: RingMove) {
  if (event === "ring_move") return kind === "slack" ? slackRingMove(move) : teamsRingMove(move);
  const label = {
    added: "added to the Tech Radar",
    removed: "removed from the Tech Radar",
    assessment_approved: "assessment approved",
  }[event];
  const text = `${move.name}: ${label}\nQuadrant: ${move.quadrant || "—"}\nRing: ${cap(move.toRing)}\nTech champion: ${move.champion || "Not set"}\n${move.reason || ""}`;
  if (kind === "slack") return { text: `${slackEscape(text)}\n${move.url}` };
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        content: {
          type: "AdaptiveCard",
          version: "1.4",
          body: [{ type: "TextBlock", wrap: true, text }],
          actions: [{ type: "Action.OpenUrl", title: "Open on the radar", url: move.url }],
        },
      },
    ],
  };
}
