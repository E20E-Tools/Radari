import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildAnswer,
  parseQuery,
  rankMatches,
  slackReply,
  teamsReply,
  toPublicTech,
  verifySlack,
  verifyTeams,
  type PublicTech,
} from "./chat-bot";
import { handleChat, type ChatDeps } from "./chat-bot.server";

const enc = new TextEncoder();
async function hmac(key: Uint8Array, data: string) {
  const k = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

const SLACK_SECRET = "slack-signing-secret";
const TEAMS_SECRET = b64(enc.encode("teams-outgoing-webhook-secret-32b"));

async function slackRequest(body: string, opts: { ts?: number; secret?: string } = {}) {
  const ts = String(opts.ts ?? Math.floor(Date.now() / 1000));
  const sig = hex(await hmac(enc.encode(opts.secret ?? SLACK_SECRET), `v0:${ts}:${body}`));
  return new Request("https://radar.example/api/public/chat/slack", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-slack-request-timestamp": ts,
      "x-slack-signature": `v0=${sig}`,
    },
    body,
  });
}
async function teamsRequest(activity: Record<string, unknown>, secret = TEAMS_SECRET) {
  const body = JSON.stringify(activity);
  const key = Uint8Array.from(atob(secret), (c) => c.charCodeAt(0));
  return new Request("https://radar.example/api/public/chat/teams", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `HMAC ${b64(await hmac(key, body))}`,
    },
    body,
  });
}

const k8s: PublicTech = {
  id: "kubernetes",
  name: "Kubernetes",
  quadrant: "platforms",
  ring: "adopt",
  description: "Container orchestration",
  rationale: "Standard platform",
  whenToUse: "Running many services",
  whenNotToUse: "A single small app",
  recommendedAlternative: "",
};
const kustomize: PublicTech = { ...k8s, id: "kustomize", name: "Kustomize", ring: "trial" };

describe("signatures", () => {
  test("Slack: valid, tampered, wrong secret, stale", async () => {
    const body = "team_id=T1&user_id=U1&text=kubernetes";
    const ok = await slackRequest(body);
    expect(await verifySlack(ok.headers, body, SLACK_SECRET)).toEqual({ ok: true });
    expect(await verifySlack(ok.headers, `${body}x`, SLACK_SECRET)).toEqual({
      ok: false,
      code: "bad_signature",
    });
    const wrong = await slackRequest(body, { secret: "other" });
    expect((await verifySlack(wrong.headers, body, SLACK_SECRET)).ok).toBe(false);
    const old = await slackRequest(body, { ts: Math.floor(Date.now() / 1000) - 301 });
    expect(await verifySlack(old.headers, body, SLACK_SECRET)).toEqual({
      ok: false,
      code: "stale",
    });
  });

  test("Teams: valid HMAC with a recent activity timestamp only", async () => {
    const now = new Date().toISOString();
    const ok = await teamsRequest({ text: "k8s", timestamp: now });
    const body = JSON.stringify({ text: "k8s", timestamp: now });
    expect(await verifyTeams(ok.headers, body, TEAMS_SECRET)).toEqual({ ok: true });
    expect((await verifyTeams(ok.headers, body.replace("k8s", "k9s"), TEAMS_SECRET)).ok).toBe(
      false,
    );
    const old = new Date(Date.now() - 10 * 60_000).toISOString();
    const stale = await teamsRequest({ text: "k8s", timestamp: old });
    expect(
      await verifyTeams(
        stale.headers,
        JSON.stringify({ text: "k8s", timestamp: old }),
        TEAMS_SECRET,
      ),
    ).toEqual({ ok: false, code: "stale" });
    expect(
      (await verifyTeams(new Headers({ authorization: "Bearer x" }), body, TEAMS_SECRET)).ok,
    ).toBe(false);
  });
});

describe("queries and answers", () => {
  test("parseQuery drops mentions, markup and filter syntax", () => {
    expect(parseQuery("<at>Radar</at>&nbsp;Kubernetes")).toEqual({
      kind: "search",
      query: "Kubernetes",
    });
    expect(parseQuery("radar node.js")).toEqual({ kind: "search", query: "node.js" });
    expect(parseQuery("c++")).toEqual({ kind: "search", query: "c++" });
    expect(parseQuery("a%,b*(c)")).toEqual({ kind: "search", query: "a b c" });
    expect(parseQuery("  ")).toEqual({ kind: "help" });
    expect(parseQuery("help")).toEqual({ kind: "help" });
  });

  test("ranking prefers exact, then prefix, then contains", () => {
    const mini = { ...k8s, id: "minikube", name: "Minikube" };
    expect(rankMatches([mini, kustomize, k8s], "ku").map((t) => t.id)).toEqual([
      "kustomize",
      "kubernetes",
      "minikube",
    ]);
    expect(rankMatches([kustomize, k8s], "kubernetes")[0]!.id).toBe("kubernetes");
  });

  test("toPublicTech keeps only the public answer fields", () => {
    const t = toPublicTech({
      id: "x",
      data: { name: "X", ring: "bogus", techChampion: "Someone", teamsUsing: ["a"] },
    });
    expect(Object.keys(t!).sort()).toEqual(
      [
        "description",
        "id",
        "name",
        "quadrant",
        "rationale",
        "recommendedAlternative",
        "ring",
        "whenNotToUse",
        "whenToUse",
      ].sort(),
    );
    expect(t!.ring).toBe("");
    expect(toPublicTech({ id: "", data: {} })).toBeNull();
  });

  test("answer shows ring, quadrant, guidance, alternative and link", () => {
    const a = buildAnswer(
      "kubernetes",
      [{ ...k8s, recommendedAlternative: "Nomad" }, kustomize],
      (q) => (q === "platforms" ? "Platforms" : ""),
      "https://radar.example",
    )!;
    expect(a.facts).toEqual([
      ["Ring", "Adopt"],
      ["Quadrant", "Platforms"],
      ["Guidance", "Use when: Running many services\nAvoid when: A single small app"],
      ["Alternative", "Nomad"],
    ]);
    expect(a.url).toBe("https://radar.example/tech/kubernetes");
    expect(a.others).toEqual(["Kustomize"]);
  });

  test("Slack and Teams replies neutralise mentions and links from data", () => {
    const evil = { ...k8s, name: "<!channel> [x](https://evil.io)" };
    const a = buildAnswer("x", [evil], () => "", "https://radar.example")!;
    const s = JSON.stringify(slackReply(a));
    expect(s).not.toContain("<!channel>");
    expect(s).toContain('"response_type":"ephemeral"');
    const t = JSON.stringify(teamsReply(a));
    expect(t).not.toContain("[x](https://evil.io)");
  });
});

function deps(over: Partial<ChatDeps> = {}) {
  const seen = { search: 0, allow: 0, feature: 0 };
  const d: ChatDeps = {
    search: async () => {
      seen.search++;
      return { items: [k8s, kustomize], quadrants: { platforms: "Platforms" } };
    },
    allow: async () => {
      seen.allow++;
      return true;
    },
    featureOn: async () => {
      seen.feature++;
      return true;
    },
    secret: (p) => (p === "slack" ? SLACK_SECRET : TEAMS_SECRET),
    site: () => "https://radar.example",
    ...over,
  };
  return { d, seen };
}

describe("handleChat", () => {
  const body = "team_id=T1&user_id=U1&command=%2Fradar&text=kubernetes";

  test("unsigned requests are refused before any database work", async () => {
    const { d, seen } = deps();
    const req = new Request("https://radar.example/api/public/chat/slack", {
      method: "POST",
      headers: { "x-slack-request-timestamp": "1", "x-slack-signature": "v0=00" },
      body,
    });
    expect((await handleChat("slack", req, d)).status).toBe(401);
    expect(seen).toEqual({ search: 0, allow: 0, feature: 0 });
  });

  test("missing secret, oversize body and switched-off service", async () => {
    expect(
      (await handleChat("slack", await slackRequest(body), deps({ secret: () => undefined }).d))
        .status,
    ).toBe(503);
    const big = await slackRequest(`text=${"a".repeat(9000)}`);
    expect((await handleChat("slack", big, deps().d)).status).toBe(413);
    const off = deps({ featureOn: async () => false });
    expect((await handleChat("slack", await slackRequest(body), off.d)).status).toBe(404);
    expect(off.seen.search).toBe(0);
  });

  test("rate limited (or limiter down) answers politely and reads nothing", async () => {
    const { d, seen } = deps({ allow: async () => false });
    const res = await handleChat("slack", await slackRequest(body), d);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { text: string }).text).toContain("Too many");
    expect(seen.search).toBe(0);
  });

  test("Slack answer is ephemeral; the rate key uses the workspace and user", async () => {
    const keys: string[] = [];
    const { d } = deps({
      allow: async (p, w, u) => {
        keys.push(`${p}|${w}|${u}`);
        return true;
      },
    });
    const res = await handleChat("slack", await slackRequest(body), d);
    const j = (await res.json()) as { response_type: string; text: string };
    expect(j.response_type).toBe("ephemeral");
    expect(j.text).toBe("Kubernetes: Adopt");
    expect(keys).toEqual(["slack|T1|U1"]);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("Teams answer is an Adaptive Card; unknown names say so", async () => {
    const { d } = deps();
    const now = new Date().toISOString();
    const res = await handleChat(
      "teams",
      await teamsRequest({
        type: "message",
        text: "<at>Radar</at> kubernetes",
        timestamp: now,
        from: { id: "29:1", aadObjectId: "aad-1" },
        channelData: { tenant: { id: "tenant-1" } },
      }),
      d,
    );
    const j = (await res.json()) as { attachments: { content: { type: string } }[] };
    expect(j.attachments[0]!.content.type).toBe("AdaptiveCard");
    const none = deps({ search: async () => ({ items: [], quadrants: {} }) });
    const r2 = await handleChat(
      "teams",
      await teamsRequest({ text: "nothing", timestamp: now }),
      none.d,
    );
    expect(((await r2.json()) as { text: string }).text).toContain("No technology");
  });

  test("the bot reads only radar_items_public with the public key", () => {
    const src = readFileSync(new URL("./chat-bot.server.ts", import.meta.url), "utf8");
    expect([...src.matchAll(/\.from\("([^"]+)"\)/g)].map((m) => m[1])).toEqual([
      "radar_items_public",
    ]);
    expect(src).toContain('process.env["SUPABASE_PUBLISHABLE_KEY"]');
    expect(src).not.toMatch(/supabaseAdmin\s*\.from/);
  });
});
