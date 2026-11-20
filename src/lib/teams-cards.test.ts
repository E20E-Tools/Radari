import { describe, expect, test } from "bun:test";
import { isValidSecretName, isValidWebhookUrl, channelReady, testPayload } from "./team-webhooks";
import { cardPayload, ringMoveCardInput, summaryCardInput, teamsCard } from "./teams-cards";

const site = "https://radar.e20e.tools";
const content = (p: ReturnType<typeof teamsCard>) => p.attachments[0]!.content;

describe("Teams URL allowlist", () => {
  test.each([
    "https://contoso.webhook.office.com/webhookb2/abc@def/IncomingWebhook/1/2",
    "https://prod-12.westeurope.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?api-version=2016-06-01&sig=x",
    "https://prod-01.uaenorth.logic.azure.com/workflows/abc/triggers/manual/paths/invoke",
    "https://default123.ab.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/x/triggers/manual/paths/invoke",
  ])("accepts %s", (url) => expect(isValidWebhookUrl("teams", url)).toBe(true));
  test.each([
    ["plain http", "http://contoso.webhook.office.com/webhookb2/x"],
    ["look-alike suffix", "https://webhook.office.com.evil.io/webhookb2/x"],
    ["bare apex", "https://webhook.office.com/webhookb2/x"],
    ["wrong path", "https://contoso.webhook.office.com/other/x"],
    ["logic app without workflow path", "https://prod-1.westeurope.logic.azure.com/admin"],
    ["custom port", "https://prod-1.westeurope.logic.azure.com:8443/workflows/x"],
    ["credentials", "https://u:p@contoso.webhook.office.com/webhookb2/x"],
    ["fragment", "https://contoso.webhook.office.com/webhookb2/x#y"],
    ["other host", "https://example.com/workflows/x"],
    ["slack host for teams", "https://hooks.slack.com/services/x"],
  ])("rejects %s", (_label, url) => expect(isValidWebhookUrl("teams", url)).toBe(false));
  test("secret names follow TEAMS_WEBHOOK_URL[_SUFFIX]", () => {
    expect(isValidSecretName("TEAMS_WEBHOOK_URL")).toBe(true);
    expect(isValidSecretName("TEAMS_WEBHOOK_URL_ARCH")).toBe(true);
    expect(isValidSecretName("RESEND_API_KEY")).toBe(false);
    expect(isValidSecretName("TEAMS_WEBHOOK_URL_")).toBe(false);
    expect(isValidSecretName("teams_webhook_url")).toBe(false);
  });
});

describe("Teams readiness", () => {
  test("Teams channels deliver only when tested ok and the switch is on", () => {
    const c = { enabled: true, kind: "teams" as const, test_status: "ok" as const };
    expect(channelReady(c, true)).toBe(true);
    expect(channelReady(c, false)).toBe(false);
    expect(channelReady({ ...c, test_status: "untested" }, true)).toBe(false);
    expect(channelReady({ ...c, test_status: "failed" }, true)).toBe(false);
    expect(channelReady({ ...c, enabled: false }, true)).toBe(false);
    expect(channelReady({ enabled: true, kind: "slack" }, false)).toBe(true);
  });
});

describe("Adaptive Card payloads", () => {
  test("card shape: Adaptive Card 1.4, English title, facts, open button", () => {
    const p = teamsCard({
      titleEn: "Hello",
      facts: [{ en: "Technology", value: "Zig" }],
      url: `${site}/tech/zig`,
    });
    expect(p.type).toBe("message");
    expect(p.attachments[0]!.contentType).toBe("application/vnd.microsoft.card.adaptive");
    const c = content(p);
    expect(c.type).toBe("AdaptiveCard");
    expect(c.version).toBe("1.4");
    expect(c.body[0]).toMatchObject({ type: "TextBlock", text: "Hello" });
    expect(c.body).toHaveLength(2);
    expect(c.body[1]).toEqual({
      type: "FactSet",
      facts: [{ title: "Technology", value: "Zig" }],
    });
    expect(c.actions).toEqual([
      {
        type: "Action.OpenUrl",
        title: "Open in Tech Radar",
        url: `${site}/tech/zig`,
      },
    ]);
  });
  test("request decided links to the request and names the deciding role only", () => {
    const input = summaryCardInput(
      {
        event: "request_decided",
        item_id: null,
        request_id: "f0f00000-0000-4000-8000-0000000000a1",
        from_ring: null,
        to_ring: "assess",
        summary: {
          name: "Zig",
          kind: "add",
          quadrant: "tools",
          outcome: "approved",
          decidedBy: "admin",
        },
      },
      site,
      () => "Tools",
    );
    expect(input.titleEn).toBe("Request decided: Zig — Approved");
    expect(input.url).toBe(`${site}/requests/f0f00000-0000-4000-8000-0000000000a1`);
    expect(input.facts.map((f) => `${f.en}=${f.value}`)).toEqual([
      "Technology=Zig",
      "Ring=Assess",
      "Outcome=Approved",
      "Decided by=Administrator",
    ]);
  });
  test("committee decision shows the ring change and links to the technology", () => {
    const input = summaryCardInput(
      {
        event: "committee_decision",
        item_id: "react",
        request_id: null,
        from_ring: "trial",
        to_ring: "adopt",
        summary: { name: "React", outcome: "approved", decidedBy: "committee" },
      },
      site,
    );
    expect(input.url).toBe(`${site}/tech/react`);
    expect(input.facts.find((f) => f.en === "Ring")?.value).toBe("Trial → Adopt");
  });
  test("summaries never carry fields beyond the public-safe facts", () => {
    const input = summaryCardInput(
      {
        event: "request_submitted",
        item_id: null,
        request_id: "r1",
        from_ring: null,
        to_ring: "trial",
        summary: {
          name: "Zig",
          kind: "add",
          quadrant: "tools",
          email: "owner@example.com",
          reason: "secret comment",
          votes: 3,
          requester: "Owner Name",
        },
      },
      site,
    );
    const json = JSON.stringify(cardPayload("teams", input));
    expect(json).not.toContain("@example.com");
    expect(json).not.toContain("secret comment");
    expect(json).not.toContain("Owner Name");
  });
  test("ring moves get an English card", () => {
    const input = ringMoveCardInput("ring_move", {
      name: "Kafka",
      quadrant: "Platforms",
      fromRing: "assess",
      toRing: "trial",
      reason: "Pilot done",
      champion: "",
      url: `${site}/tech/kafka`,
    });
    expect(input.titleEn).toBe("Kafka moved on the Tech Radar");
    expect(input.facts.find((f) => f.en === "Ring")?.value).toBe("Assess → Trial");
  });
  test("monthly evaluation summary counts technologies", () => {
    const input = summaryCardInput(
      {
        event: "evaluation_summary",
        item_id: "",
        request_id: null,
        from_ring: null,
        to_ring: "",
        summary: { month: "2026-11", items: 7 },
      },
      site,
    );
    expect(input.titleEn).toBe("Monthly evaluation reminder: 7 technologies due for review");
    expect(input.url).toBe(`${site}/technologies`);
  });
  test("the Teams test message is an English-only card", () => {
    const c = content(testPayload("teams", site) as ReturnType<typeof teamsCard>);
    expect(JSON.stringify(c)).not.toMatch(/[\u0600-\u06FF]/);
  });
});
