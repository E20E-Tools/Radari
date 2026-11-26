import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  azdoWorkItemBody,
  jiraIssueBody,
  normaliseTarget,
  parseCreated,
  parseStatus,
  targetErrors,
  TARGET_RULES,
  ticketApi,
  ticketContent,
  ticketRetrySeconds,
  type TicketRow,
} from "./ticketing";
import { createTicket, flushTickets, ticketCall } from "./ticketing.server";

const SITE = "https://radar.example";
const jira = normaliseTarget({
  provider: "jira",
  jira_site: "https://Acme.atlassian.net/",
  jira_project: "rad",
  jira_issue_type: "Task",
});
const azdo = normaliseTarget({
  provider: "azure_devops",
  azdo_org: "acme",
  azdo_project: "Platform Team",
  azdo_work_item_type: "Issue",
});
const decision: TicketRow = {
  id: 1,
  event: "committee_approved",
  item_id: "kubernetes",
  summary: {
    name: "Kubernetes",
    outcome: "approved_with_conditions",
    ref: 42,
    proposedRing: "adopt",
    decision: "Approved for platform teams <script>alert(1)</script>",
    conditions: "Pilot first",
    conditionExpires: "2027-06-30",
    decidedAt: "2026-11-26T10:00:00Z",
  },
};

describe("ticket targets", () => {
  test("only Atlassian Cloud sites and Azure DevOps organisations are accepted", () => {
    expect(jira.jira_site).toBe("acme.atlassian.net");
    expect(jira.jira_project).toBe("RAD");
    expect(targetErrors(jira)).toEqual([]);
    expect(targetErrors(azdo)).toEqual([]);
    for (const site of ["evil.example.com", "acme.atlassian.net.evil.io", "a_b.atlassian.net"])
      expect(targetErrors({ ...jira, jira_site: site })).toContain("jira_site");
    expect(targetErrors({ ...azdo, azdo_project: "../../_apis" })).toContain("azdo_project");
    expect(targetErrors({ ...azdo, azdo_org: "acme/evil" })).toContain("azdo_org");
    expect(targetErrors({ ...jira, jira_project: null })).toContain("jira_project");
    expect(ticketApi({ ...jira, jira_site: "evil.io" })).toBeNull();
  });

  test("API addresses are fixed hosts built from validated settings", () => {
    expect(ticketApi(jira)!.create).toBe("https://acme.atlassian.net/rest/api/3/issue");
    expect(ticketApi(jira)!.browse("RAD-7")).toBe("https://acme.atlassian.net/browse/RAD-7");
    const a = ticketApi(azdo)!;
    expect(a.create).toBe(
      "https://dev.azure.com/acme/Platform%20Team/_apis/wit/workitems/$Issue?api-version=7.1",
    );
    expect(a.browse("12")).toBe("https://dev.azure.com/acme/Platform%20Team/_workitems/edit/12");
  });

  test("TypeScript rules match the staged SQL CHECK constraints", () => {
    const sql = readFileSync(
      new URL("../../drizzle/migrations/0149_ticketing_chat_integrations.sql", import.meta.url),
      "utf8",
    );
    for (const [key, rule] of Object.entries(TARGET_RULES))
      expect(sql).toContain(`${key} ~ '${rule.source}'`);
  });
});

describe("ticket content", () => {
  test("decision tickets carry decision, technology and link back; never people or votes", () => {
    const c = ticketContent(decision, SITE);
    expect(c.title).toBe("[Tech Radar] Committee decision: Kubernetes — Approved with conditions");
    expect(c.link).toBe("https://radar.example/tech/kubernetes");
    const labels = c.lines.map(([k]) => k);
    expect(labels).toEqual([
      "Technology",
      "Decision",
      "Committee item",
      "Proposed ring",
      "Decision text",
      "Conditions",
      "Date",
      "Link",
    ]);
    const priv = ticketContent({ ...decision, summary: { name: "X", outcome: "rejected" } }, SITE);
    expect(priv.lines).toContainEqual(["Decision text", "Not public"]);
  });

  test("Hold tickets show the move and reason; no item links to the decisions log", () => {
    const c = ticketContent(
      {
        id: 2,
        event: "ring_hold",
        item_id: null,
        summary: { name: "Old ORM", fromRing: "trial", toRing: "hold", reason: "Unmaintained" },
      },
      SITE,
    );
    expect(c.title).toBe("[Tech Radar] Old ORM moved to Hold");
    expect(c.lines).toContainEqual(["Move", "Trial → Hold"]);
    expect(c.link).toBe("https://radar.example/decisions");
  });

  test("Jira uses ADF text nodes; Azure DevOps escapes every HTML value", () => {
    const j = jiraIssueBody(decision, jira, SITE);
    expect(j.fields.project.key).toBe("RAD");
    expect(JSON.stringify(j)).toContain('"href":"https://radar.example/tech/kubernetes"');
    const a = JSON.stringify(azdoWorkItemBody(decision, SITE));
    expect(a).not.toContain("<script>");
    expect(a).toContain("&lt;script&gt;");
  });

  test("responses: strict keys, status names, retry waits", () => {
    expect(parseCreated("jira", { key: "RAD-12", self: "https://evil.io" })).toEqual({
      key: "RAD-12",
      status: "Created",
    });
    expect(parseCreated("jira", { key: "<x>" })).toBeNull();
    expect(parseCreated("azure_devops", { id: 99, fields: { "System.State": "New" } })).toEqual({
      key: "99",
      status: "New",
    });
    expect(parseCreated("azure_devops", { id: "99" })).toBeNull();
    expect(parseStatus("jira", { fields: { status: { name: "In Progress" } } })).toBe(
      "In Progress",
    );
    expect(ticketRetrySeconds(0, null)).toBe(60);
    expect(ticketRetrySeconds(3, null)).toBe(480);
    expect(ticketRetrySeconds(0, "120")).toBe(120);
    expect(ticketRetrySeconds(10, null)).toBe(61_440);
  });
});

type Call = { url: string; init: RequestInit };
const fakeFetch = (res: () => Response, calls: Call[]) =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return res();
  }) as unknown as typeof fetch;

describe("ticket delivery", () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env["TICKETING_JIRA_EMAIL"] = "bot@acme.example";
    process.env["TICKETING_JIRA_API_TOKEN"] = "jira-token";
    process.env["TICKETING_AZDO_PAT"] = "azdo-pat";
  });
  afterEach(() => {
    for (const k of ["TICKETING_JIRA_EMAIL", "TICKETING_JIRA_API_TOKEN", "TICKETING_AZDO_PAT"])
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
  });

  test("creates a Jira issue with Basic auth, no redirects, link rebuilt from settings", async () => {
    const calls: Call[] = [];
    const r = await createTicket(
      decision,
      jira,
      SITE,
      fakeFetch(
        () => Response.json({ key: "RAD-3", self: "https://evil.io/x" }, { status: 201 }),
        calls,
      ),
    );
    expect(r).toEqual({
      ok: true,
      key: "RAD-3",
      url: "https://acme.atlassian.net/browse/RAD-3",
      status: "Created",
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://acme.atlassian.net/rest/api/3/issue");
    expect(calls[0]!.init.redirect).toBe("manual");
    const auth = (calls[0]!.init.headers as Record<string, string>)["Authorization"];
    expect(auth).toBe(`Basic ${btoa("bot@acme.example:jira-token")}`);
  });

  test("Azure DevOps uses JSON Patch and the PAT", async () => {
    const calls: Call[] = [];
    const r = await createTicket(
      { ...decision, event: "committee_rejected" },
      azdo,
      SITE,
      fakeFetch(() => Response.json({ id: 77, fields: { "System.State": "To Do" } }), calls),
    );
    expect(r.ok && r.key).toBe("77");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json-patch+json");
    expect(headers["Authorization"]).toBe(`Basic ${btoa(":azdo-pat")}`);
  });

  test("refuses redirects, keeps Retry-After, and never calls out without secrets", async () => {
    const calls: Call[] = [];
    const redirect = await ticketCall(
      "https://acme.atlassian.net/x",
      { method: "GET", auth: "Basic x" },
      fakeFetch(
        () => new Response(null, { status: 302, headers: { Location: "https://evil.io" } }),
        calls,
      ),
    );
    expect(redirect.error).toBe("redirect_refused");
    const limited = await createTicket(
      decision,
      jira,
      SITE,
      fakeFetch(
        () => new Response("slow down", { status: 429, headers: { "Retry-After": "90" } }),
        calls,
      ),
    );
    expect(limited).toEqual({ ok: false, error: "http_429", retryAfter: "90" });
    delete process.env["TICKETING_JIRA_API_TOKEN"];
    const before = calls.length;
    expect(
      await createTicket(
        decision,
        jira,
        SITE,
        fakeFetch(() => new Response(), calls),
      ),
    ).toEqual({
      ok: false,
      error: "missing_secrets",
      retryAfter: null,
    });
    expect(calls.length).toBe(before);
  });

  test("oversized or malformed answers are not trusted", async () => {
    const big = await ticketCall(
      "https://acme.atlassian.net/x",
      { method: "GET", auth: "Basic x" },
      fakeFetch(() => new Response("x".repeat(70_000)), []),
    );
    expect(big.error).toBe("too_large");
    const bad = await createTicket(
      decision,
      jira,
      SITE,
      fakeFetch(() => new Response("{nope"), []),
    );
    expect(bad).toEqual({ ok: false, error: "bad_json", retryAfter: null });
  });

  const fakeDb = (connector: Record<string, unknown>, rows: unknown[]) => {
    const rpc: { fn: string; args: Record<string, unknown> }[] = [];
    const client = {
      from: () => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: connector, error: null }) }),
        }),
      }),
      rpc: async (fn: string, args: Record<string, unknown>) => {
        rpc.push({ fn, args });
        if (fn === "ticket_claim_batch") return { data: rows, error: null };
        if (fn === "ticket_status_due") return { data: [], error: null };
        return { data: "ok", error: null };
      },
    };
    return { client, rpc };
  };
  const live = { ...jira, enabled: true, delivery_released: true, test_status: "ok" };

  test("held delivery claims nothing and calls no provider", async () => {
    const calls: Call[] = [];
    for (const c of [
      { ...live, delivery_released: false },
      { ...live, enabled: false },
      { ...live, test_status: "failed" },
    ]) {
      const { client, rpc } = fakeDb(c, [{ ...decision, attempts: 0 }]);
      expect(
        await flushTickets(
          client,
          10,
          fakeFetch(() => new Response(), calls),
        ),
      ).toEqual({
        sent: 0,
        failed: 0,
        refreshed: 0,
      });
      expect(rpc).toEqual([]);
    }
    expect(calls).toEqual([]);
  });

  test("released delivery records each result through the audited database function", async () => {
    const { client, rpc } = fakeDb(live, [
      { ...decision, attempts: 0 },
      { ...decision, id: 2, attempts: 2 },
    ]);
    let n = 0;
    const out = await flushTickets(
      client,
      10,
      fakeFetch(
        () =>
          n++ === 0
            ? Response.json({ key: "RAD-9" }, { status: 201 })
            : new Response(null, { status: 503 }),
        [],
      ),
    );
    expect(out).toEqual({ sent: 1, failed: 1, refreshed: 0 });
    const results = rpc.filter((r) => r.fn === "ticket_record_result").map((r) => r.args);
    expect(results[0]).toMatchObject({ _id: 1, _ok: true, _key: "RAD-9" });
    expect(results[1]).toMatchObject({
      _id: 2,
      _ok: false,
      _error: "http_503",
      _retry_seconds: 240,
    });
  });

  test("application code never releases the delivery hold", () => {
    for (const f of ["ticketing.server.ts", "ticketing.functions.ts"]) {
      const src = readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src).not.toMatch(/delivery_released\s*:\s*true/);
      expect(src).not.toMatch(/\.update\(/);
    }
  });
});
