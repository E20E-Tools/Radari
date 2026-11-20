import { describe, expect, test } from "bun:test";
import { isValidWebhookUrl, slackRingMove, teamsRingMove } from "./team-webhooks";

describe("webhook URLs", () => {
  test("only real Slack and Teams endpoints are accepted", () => {
    expect(isValidWebhookUrl("slack", "https://hooks.slack.com/services/T/B/x")).toBe(true);
    expect(isValidWebhookUrl("slack", "https://evil.io/services/x")).toBe(false);
    expect(isValidWebhookUrl("slack", "http://hooks.slack.com/services/x")).toBe(false);
    expect(isValidWebhookUrl("teams", "https://acme.webhook.office.com/webhookb2/x")).toBe(true);
    expect(isValidWebhookUrl("teams", "https://prod-1.westus.logic.azure.com/workflows/x")).toBe(
      true,
    );
    expect(isValidWebhookUrl("teams", "https://webhook.office.com.evil.io/x")).toBe(false);
  });
});

describe("ring-move cards", () => {
  test("Slack neutralizes mentions and disguised links in all event kinds", () => {
    for (const event of itemEvents) {
      const payload = JSON.stringify(
        eventPayload("slack", event, {
          name: "<!channel>",
          quadrant: "<@U1>",
          fromRing: "trial",
          toRing: "adopt",
          reason: "<!channel> & <https://evil.example|safe>",
          champion: "<@U2>",
          url: "https://radar.example/tech/test",
        }),
      );
      expect(payload).not.toContain("<!channel>");
      expect(payload).not.toContain("<@U1>");
      expect(payload).toContain("&lt;!channel&gt;");
      expect(payload).toContain("&amp;");
    }
  });
  const m = {
    name: "Kafka",
    quadrant: "Platforms",
    fromRing: "trial",
    toRing: "adopt",
    reason: "Proven in 3 teams",
    champion: "Sara",
    url: "https://radar.e20e.tools/tech/kafka",
  };
  test("cards carry name, quadrant, move, reason, champion and link", () => {
    const s = JSON.stringify(slackRingMove(m));
    const t = JSON.stringify(teamsRingMove(m));
    for (const x of [s, t]) {
      for (const v of ["Kafka", "Platforms", "Trial → Adopt", "Proven in 3 teams", "Sara", m.url])
        expect(x).toContain(v);
    }
  });
});

import {
  webhookEvents,
  itemEvents,
  eventPayload,
  matchesEvent,
  deliveryDecision,
  retryAfterMs,
} from "./team-webhooks";

describe("channel event selection and dedupe", () => {
  test("only enabled subscribed channels match", () => {
    for (const event of webhookEvents) {
      expect(matchesEvent({ enabled: true, events: [event] }, event)).toBe(true);
      expect(matchesEvent({ enabled: false, events: [event] }, event)).toBe(false);
      expect(matchesEvent({ enabled: true, events: [] }, event)).toBe(false);
    }
    expect(matchesEvent({ enabled: true, events: ["added"] }, "removed")).toBe(false);
  });
  test("successful channels never retry while failed channels can retry independently", () => {
    expect(deliveryDecision()).toBe("send");
    expect(deliveryDecision({ status: "sent", attempts: 1 })).toBe("done");
    expect(deliveryDecision({ status: "failed", attempts: 4 })).toBe("send");
    expect(deliveryDecision({ status: "failed", attempts: 5 })).toBe("dead");
    expect(
      deliveryDecision(
        { status: "failed", attempts: 1, next_attempt_at: new Date(2000).toISOString() },
        1000,
      ),
    ).toBe("wait");
    expect(
      deliveryDecision(
        { status: "failed", attempts: 1, next_attempt_at: new Date(2000).toISOString() },
        2000,
      ),
    ).toBe("send");
  });
  test("Retry-After supports seconds, dates and safe fallbacks", () => {
    expect(retryAfterMs("120", 0)).toBe(120000);
    expect(retryAfterMs(new Date(120000).toUTCString(), 0)).toBe(120000);
    expect(retryAfterMs(null)).toBe(60000);
    expect(retryAfterMs("invalid")).toBe(60000);
  });
  test("all event kinds have distinct cards for both services", () => {
    const move = {
      name: "Kafka",
      quadrant: "Platforms",
      fromRing: "trial",
      toRing: "adopt",
      reason: "Reviewed",
      champion: "Sara",
      url: "https://radar.example/tech/kafka",
    };
    for (const kind of ["slack", "teams"] as const) {
      for (const event of itemEvents) {
        const card = JSON.stringify(eventPayload(kind, event, move));
        for (const value of [move.name, move.quadrant, move.reason, move.champion, move.url])
          expect(card).toContain(value);
        if (event !== "ring_move") {
          expect(card).not.toContain("Trial → Adopt");
          expect(card).toContain(
            event === "added"
              ? "added to"
              : event === "removed"
                ? "removed from"
                : "assessment approved",
          );
        }
      }
    }
  });
});
