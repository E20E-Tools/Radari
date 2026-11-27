import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

// Step 8: every AI entry point is registered, guarded (auth + its own service switch), reaches the
// provider only through one admission that names the model it actually calls, and records usage
// exactly once (estimated + flagged when the provider reports nothing). The real middleware (requireSupabaseAuth, featureGuard → requireFeature) and the real
// budgeted paths run; only the transport (fetch), the Start request accessor and the database are faked.

type Mw = { server: (o: Record<string, unknown>) => Promise<unknown> };
type Fn = ((...a: unknown[]) => unknown) & {
  middleware: Mw[];
  validator?: (d: unknown) => unknown;
  handlerFn: (o: { data: unknown; context: unknown }) => Promise<unknown>;
};

let currentRequest: Request | undefined;
mock.module("@tanstack/react-start/server", () => ({ getRequest: () => currentRequest }));
mock.module("@tanstack/react-start", () => {
  // Records the real middleware array each server function is built with; the runtime builder
  // does not expose it on the exported function, so this is the narrowest readable seam.
  const createServerFn = () => {
    const st: { mw: Mw[]; validator?: (d: unknown) => unknown } = { mw: [] };
    const chain = {
      middleware: (m: Mw[]) => ((st.mw = [...st.mw, ...m]), chain),
      validator: (v: (d: unknown) => unknown) => ((st.validator = v), chain),
      handler: (h: Fn["handlerFn"]) =>
        Object.assign(() => undefined, {
          middleware: st.mw,
          validator: st.validator,
          handlerFn: h,
        }),
    };
    return chain;
  };
  const createMiddleware = () => ({ server: (fn: Mw["server"]) => ({ server: fn }) });
  return { createServerFn, createMiddleware };
});
mock.module("@tanstack/react-router", () => ({
  createFileRoute: (path: string) => (options: unknown) => ({ path, options }),
}));

// ---------- fake database ----------
type Call = { fn: string; args: Record<string, unknown> };
const S = {
  configuredModel: "llama-test",
  disabled: new Set<string>(),
  provider: "ok" as "ok" | "nousage" | "fail",
  admin: [] as Call[],
  user: [] as Call[],
  guardKeys: [] as string[],
  calledModels: [] as string[],
  fetched: [] as string[],
  /** RPCs that answer false (permission checks), reset before each test. */
  denied: new Set<string>(),
};

const items = [
  {
    id: "t1",
    data: {
      name: "Kubernetes",
      quadrant: "tools",
      ring: "adopt",
      documentationUrl: "https://docs.example.com/k8s",
    },
  },
  { id: "t2", data: { name: "Terraform", quadrant: "tools", ring: "trial" } },
];
const tables: Record<string, unknown[]> = {
  radar_items_public: items,
  radar_items: items,
  radar_config: [{ value: [{ id: "tools", name: "Tools" }] }],
  ai_provider_settings: [{ base_url: "https://api.groq.com/openai/v1", model: "" }],
  ai_suggestions: [],
  user_roles: [{ role: "editor" }],
  technology_requests: [
    { kind: "add", payload: { name: "Kubernetes", quadrant: "tools", ring: "adopt" } },
  ],
  assistant_logs: [{ id: "00000000-0000-4000-8000-000000000001" }],
  gov_meetings: [
    {
      id: "00000000-0000-4000-8000-0000000000aa",
      title: "November board",
      scheduled_at: "2026-11-01T09:00:00Z",
      location: "",
      quorum_required: 2,
    },
  ],
  gov_items: [
    {
      id: "00000000-0000-4000-8000-0000000000cc",
      ref: 1,
      kind: "ring_move",
      title: "Kubernetes",
      summary: "Keep in adopt",
      technology_id: "t1",
      proposed_ring: "adopt",
      risk: "low",
      requirements: [],
    },
  ],
  gov_attendance: [],
  gov_members: [],
  gov_decisions: [],
  technology_stewardship: [
    {
      item_id: "t1",
      owner_user_id: null,
      criticality: "normal",
      last_reviewed: null,
      next_review: null,
      plan_kind: "none",
      migration_milestone: "",
      sunset_date: null,
      relations: [{ target: "t2", type: "integrates_with", note: "testgjgj" }],
      dependencies: [],
    },
  ],
  adopt_security_reviews: [],
  review_events: [],
  technology_lifecycle: [
    {
      release_notes_url: "https://docs.example.com/k8s/releases",
      eol_cycle: "1.31",
      licence: "Apache-2.0",
    },
  ],
  radar_change_events: [
    { actor: "22222222-2222-4222-8222-222222222222", created_at: "2026-10-01T00:00:00Z" },
  ],
  team_usage: [],
};

function builder(table: string) {
  const rows = () =>
    table === "ai_provider_settings"
      ? [{ base_url: "https://api.groq.com/openai/v1", model: S.configuredModel }]
      : table === "ai_suggestions"
        ? []
        : (tables[table] ?? []);
  const q: Record<string, unknown> = {};
  for (const m of [
    "select",
    "eq",
    "limit",
    "order",
    "in",
    "gte",
    "lt",
    "lte",
    "is",
    "neq",
    "update",
    "range",
  ])
    q[m] = () => q;
  q["insert"] = () => ({
    ...q,
    then: (r: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(r),
    select: () => ({
      maybeSingle: async () => ({ data: { id: "s1" }, error: null }),
      single: async () => ({ data: { id: "s1" }, error: null }),
    }),
  });
  q["maybeSingle"] = async () => ({ data: rows()[0] ?? null, error: null });
  q["single"] = q["maybeSingle"];
  q["then"] = (r: (v: unknown) => unknown, j?: (e: unknown) => unknown) =>
    Promise.resolve({ data: rows(), error: null }).then(r, j);
  return q;
}

function begin(args: Record<string, unknown>) {
  // Mirrors ai_begin_budget_core: _model NULL = configured provider model.
  const model = (args["_model"] as string | undefined) ?? S.configuredModel;
  return {
    ok: true,
    id: `g${S.admin.length}`,
    max_output_tokens: 800,
    timeout_ms: 5000,
    log_prompts: false,
    remaining_today: 5,
    model,
  };
}

const supabaseAdmin = {
  from: (t: string) => builder(t),
  rpc: async (fn: string, args: Record<string, unknown>) => {
    S.admin.push({ fn, args });
    if (fn === "ai_begin" || fn === "ai_begin_scheduled" || fn === "ai_begin_attributed")
      return { data: begin(args), error: null };
    return { data: null, error: null };
  },
};
mock.module("@/integrations/supabase/client.server", () => ({ supabaseAdmin }));

const userDb = {
  from: (t: string) => builder(t),
  rpc: async (fn: string, args: Record<string, unknown>) => {
    S.user.push({ fn, args });
    if (fn === "feature_allowed") {
      S.guardKeys.push(String(args["_key"]));
      return { data: !S.disabled.has(String(args["_key"])), error: null };
    }
    if (S.denied.has(fn)) return { data: false, error: null };
    if (fn === "radar_config_public")
      return {
        data: [{ key: "categories", value: [{ id: "tools", name: "Tools" }] }],
        error: null,
      };
    return { data: true, error: null };
  },
  // Admin-only functions confirm the session with Auth (admin-session.ts); this one is live.
  auth: {
    getUser: async (jwt: string) => ({
      data: { user: jwt === "live-token" ? { id: "11111111-1111-4111-8111-111111111111" } : null },
      error: jwt === "live-token" ? null : { code: "session_not_found" },
    }),
  },
};
const ctx = {
  supabase: userDb,
  userId: "11111111-1111-4111-8111-111111111111",
  claims: {},
  accessToken: "live-token",
};

// ---------- fake transport ----------
const REPLY = JSON.stringify({
  summary: "Kubernetes stays in adopt.",
  overview: "Kubernetes is the standard container orchestrator.",
  fit: "fit",
  quadrant: "tools",
  ring: "adopt",
  reason: "Proven.",
  confidence: 0.5,
  evidence: [],
});
// Strict-schema (Responses) features validate replies at runtime, so each gets a schema-valid body.
const SCHEMA_REPLY: Record<string, string> = {
  radar_suggestion: JSON.stringify({
    name: "Kubernetes",
    quadrant: "tools",
    ring: "adopt",
    descriptionEn: "Container orchestrator.",
    rationaleEn: "Proven.",
    tags: ["containers"],
  }),
  request_advice: JSON.stringify({
    fit: "fit",
    quadrant: "tools",
    ring: "adopt",
    reason: "Proven.",
  }),
  move_explain: JSON.stringify({
    why: "Mature.",
    evidence: "General knowledge only.",
    risks: "Skills.",
    impact: "Teams use it by default.",
    confidence: "medium",
    checks: [],
  }),
  move_reason: JSON.stringify({
    why: "The pilot finished.",
    evidence: "[pilot results]",
    impact: "Teams adopt it for new work.",
    questions: [],
  }),
  draft_check: JSON.stringify({
    ready: false,
    missing: ["Licence and cost"],
    tips: [],
    similar: [],
  }),
  item_gaps: JSON.stringify({
    description: "",
    rationale: "",
    whenToUse: "Container platforms.",
    whenNotToUse: "",
    recommendedAlternative: "",
  }),
  item_review: JSON.stringify({
    recommendation: "keep",
    ring: "adopt",
    summary: "Stable.",
    checks: [],
  }),
  consistency: JSON.stringify({ issues: [] }),
  briefing: JSON.stringify({
    headline: "Steady quarter.",
    highlights: [],
    changes: [],
    decisions: [],
    risks: [],
    next: [],
  }),
  radar_search: JSON.stringify({
    answer: "Kubernetes.",
    matches: [{ name: "Kubernetes", why: "Orchestration." }],
  }),
  follow_digest: JSON.stringify({ summary: "No changes.", items: [] }),
  column_mapping: JSON.stringify({ columns: [{ column: "Name", field: "name" }] }),
  change_proposal: JSON.stringify({
    action: "move",
    name: "Kubernetes",
    quadrant: "tools",
    ring: "trial",
    description: "",
    rationale: "",
    whenToUse: "",
    whenNotToUse: "",
    recommendedAlternative: "",
    techChampion: "",
    teamsUsing: "",
    license: "",
    securityStatus: "",
    nextReviewDate: "",
    documentationUrl: "",
    adrUrl: "",
    addTags: [],
    removeTags: [],
    reply: "I prepared a move.",
  }),
  docs_answer: JSON.stringify({
    found: true,
    answer: "Kubernetes orchestrates containers.",
    excerpts: ["Kubernetes orchestrates containers."],
  }),
  cyber_brief: JSON.stringify({
    summary: "Container platform.",
    dataHandled: "Not stated",
    integrations: "Not stated",
    access: "Not stated",
    gaps: [],
    checks: [],
    outcome: "need_info",
    note: "To verify: [version in use]",
  }),
  owner_review: JSON.stringify({
    summary: "Stable.",
    changes: [],
    ringFits: true,
    ring: "adopt",
    ringNote: "Still the default.",
    questions: [],
  }),
  exit_plan: JSON.stringify({
    replacement: "Terraform",
    why: "Already in Trial.",
    milestone: "Pilot one team.",
    sunsetMonths: 12,
    phases: [{ name: "Prepare", steps: ["List teams."] }],
    risks: [],
  }),
  request_triage: JSON.stringify({
    priority: "normal",
    routes: ["section_editors"],
    needsCommittee: false,
    reason: "Small change.",
    duplicates: [],
    missing: [],
  }),
  text_fixes: JSON.stringify({
    fixes: [
      {
        technology: "Kubernetes",
        field: "relationNote",
        relatedTo: "Terraform",
        current: "testgjgj",
        suggested: "Provisions clusters.",
        reason: "Placeholder text",
      },
    ],
  }),
  report_view_spec: JSON.stringify({
    version: 1,
    kind: "report",
    title: "Hold technologies",
    description: "",
    blocks: [
      {
        title: "Hold",
        source: "technologies",
        display: "table",
        filters: [{ field: "ring", op: "eq", value: "hold", values: [], days: 0 }],
        columns: ["name", "recommendedAlternative"],
        groupBy: [],
        dateBucket: "none",
        sort: "label_asc",
        limit: 100,
      },
    ],
  }),
  dashboard_view_spec: JSON.stringify({
    version: 1,
    kind: "dashboard",
    title: "Rings",
    description: "",
    blocks: [
      {
        title: "Per ring",
        source: "technologies",
        display: "bar",
        filters: [],
        columns: [],
        groupBy: ["ring"],
        dateBucket: "none",
        sort: "value_desc",
        limit: 20,
      },
    ],
  }),
  release_notes: JSON.stringify({
    covers: "1.31",
    breaking: ["Removed the old API."],
    licence: [],
    security: ["Fixed one advisory."],
    actions: [],
    summary: "One breaking change.",
  }),
  impact: JSON.stringify({
    summary: "Small.",
    affected: [],
    risks: [],
    recommendation: "Approve.",
  }),
  adr_review: JSON.stringify({
    verdict: "needs_work",
    summary: "Thin on options.",
    conflicts: [],
    relatedDecisions: [],
    missing: ["Options considered"],
    suggestions: [],
  }),
  ring_impact: JSON.stringify({
    summary: "Terraform integrates with it.",
    severity: "medium",
    affected: [{ who: "Terraform", how: "Integration to replace." }],
    actions: [],
    risks: [],
  }),
  duplicate_check: JSON.stringify({
    verdict: "duplicate",
    summary: "Already on the radar.",
    matches: [
      { name: "Kubernetes", relation: "same", why: "Same product." },
      { name: "Invented", relation: "related", why: "Not a candidate." },
    ],
  }),
  request_writer: JSON.stringify({
    name: "Kubernetes",
    quadrant: "Tools",
    ring: "trial",
    description: "Container orchestrator.",
    opportunities: "[to confirm: teams]",
    reason: "Pilot finished.",
    stillMissing: ["Licence and cost"],
  }),
  committee_questions: JSON.stringify({
    summary: "Adds Kubernetes in Adopt.",
    questions: [{ theme: "security", question: "Who patches clusters?", why: "Ops load." }],
    missingEvidence: [],
  }),
  owner_suggestion: JSON.stringify({
    summary: "Candidate 1 edits it most.",
    picks: [{ candidate: "Candidate 1", why: "Recent edits." }],
    ownerTeam: "",
  }),
};
const sse = (events: unknown[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n`).join("") + "data: [DONE]\n", {
    status: 200,
  });
const realFetch = globalThis.fetch;
async function fakeFetch(input: unknown, init?: RequestInit): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("dns-query") || url.includes("dns.google"))
    return Response.json({ Status: 0, Answer: [{ type: 1, data: "8.8.8.8" }] });
  if (url.startsWith("https://db.test/rest/v1/feature_flags_public"))
    return Response.json(
      ["ai", "ai_monthly_review"].map((key) => ({
        key,
        enabled: !S.disabled.has(key),
        audience: "everyone",
      })),
    );
  if (url.startsWith("https://docs.example.com/"))
    return new Response(
      "<title>Kubernetes docs</title><p>Kubernetes orchestrates containers.</p>",
      {
        headers: { "content-type": "text/html" },
      },
    );
  S.fetched.push(url);
  S.calledModels.push(String(JSON.parse(String(init?.body))["model"]));
  if (S.provider === "fail") return new Response("down", { status: 500 });
  const withUsage = S.provider === "ok";
  if (url === "https://api.groq.com/openai/v1/chat/completions") {
    const sys = String(JSON.stringify(JSON.parse(String(init?.body))?.messages ?? ""));
    const schemaName = Object.keys(SCHEMA_REPLY).find((k) => sys.includes(`Schema id: ${k}.`));
    const content = schemaName ? SCHEMA_REPLY[schemaName] : REPLY;
    return sse([
      { choices: [{ delta: { content } }] },
      { choices: [{ delta: {}, finish_reason: "stop" }] },
      ...(withUsage ? [{ choices: [], usage: { prompt_tokens: 11, completion_tokens: 7 } }] : []),
    ]);
  }
  throw new Error(`unexpected fetch ${url}`);
}

beforeEach(() => {
  Object.assign(S, {
    configuredModel: "llama-test",
    disabled: new Set<string>(),
    provider: "ok",
    admin: [],
    user: [],
    guardKeys: [],
    calledModels: [],
    fetched: [],
    denied: new Set<string>(),
  });
  currentRequest = undefined;
  Object.assign(process.env, {
    SUPABASE_URL: "https://db.test",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    GROQ_API_KEY: "gsk_test",
    CRON_SECRET: "cron-secret-test",
  });
  globalThis.fetch = fakeFetch as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const { requireSupabaseAuth } = await import("@/integrations/supabase/auth-middleware");
const { FEATURES } = await import("./features");
const mods = {
  assistant: await import("./assistant.functions"),
  insights: await import("./ai-insights.functions"),
  classify: await import("./ai-classify.functions"),
  advice: await import("./request-advice.functions"),
  gov: await import("./gov.functions"),
  tools: await import("./ai-tools.functions"),
  work: await import("./ai-work.functions"),
  docs: await import("./ai-docs.functions"),
  release: await import("./ai-release-notes.functions"),
  arch: await import("./ai-architecture.functions"),
  views: await import("./ai-view-builder.functions"),
};
const { runAssistant } = await import("./assistant-run.server");

describe("streamed assistant shared lifecycle", () => {
  const input = {
    lang: "en" as const,
    requestId: "stream-test-id",
    messages: [{ role: "user" as const, content: "Which ring is Kubernetes in?" }],
  };
  test("progress phases arrive before settlement; answer text only after it", async () => {
    const seen: string[] = [];
    const result = await runAssistant(input, ctx as never, {
      onProgress: (phase) => {
        seen.push(phase);
        expect(finishes()).toHaveLength(0);
      },
    });
    expect(result.ok).toBe(true);
    expect(seen).toEqual(["checking", "generating", "finalizing"]);
    expect(finishes()).toHaveLength(1);
  });
  test("Stop after first token settles partial estimated usage once", async () => {
    const abort = new AbortController();
    const result = await runAssistant(input, ctx as never, {
      signal: abort.signal,
      onProgress: (phase) => {
        if (phase === "generating") abort.abort();
      },
    });
    expect(result.ok).toBe(false);
    expect(finishes()).toHaveLength(1);
    expect(finishes()[0]?.args["_status"]).toBe("cancelled");
    expect(finishes()[0]?.args["_output_chars"]).toBeGreaterThan(0);
    expect(finishes()[0]?.args["_estimated"]).toBe(true);
  });
  test("already-disconnected request releases its admission", async () => {
    const abort = new AbortController();
    abort.abort();
    const result = await runAssistant(input, ctx as never, { signal: abort.signal });
    expect(result.ok).toBe(false);
    expect(finishes()).toHaveLength(1);
    expect(finishes()[0]?.args["_status"]).toBe("cancelled");
  });
});
const cron = (await import("@/routes/api/public/jobs/ai-monthly-review")).Route as unknown as {
  path: string;
  options: { server: { handlers: { POST: (o: { request: Request }) => Promise<Response> } } };
};

/** Runs the real middleware chain then the real handler; `skipAuth` injects a signed-in context. */
async function invoke(fn: Fn, data: unknown, skipAuth = true): Promise<unknown> {
  const parsed = fn.validator ? fn.validator(data) : data;
  const chain = skipAuth ? fn.middleware.filter((m) => m !== requireSupabaseAuth) : fn.middleware;
  const run = async (i: number, context: unknown): Promise<unknown> => {
    if (i === chain.length) return fn.handlerFn({ data: parsed, context });
    let out: unknown;
    await chain[i]!.server({
      context,
      data: parsed,
      next: async (o?: { context?: object }) => {
        out = await run(i + 1, { ...(context as object), ...(o?.context ?? {}) });
        return out;
      },
    });
    return out;
  };
  return run(0, skipAuth ? ctx : {});
}

const rid = "req-abcdef12";
type Entry = {
  name: string;
  fn: Fn;
  feature: string;
  guards: string[];
  data: unknown;
  /** Model the entry point calls: the admin-configured one or the code-fixed advice model. */
  model?: "configured";
};
const ENTRIES: Entry[] = [
  {
    name: "askAssistant",
    fn: mods.assistant.askAssistant as never,
    feature: "ai_assistant",
    guards: ["ai_assistant"],
    data: {
      lang: "en",
      requestId: rid,
      messages: [{ role: "user", content: "Which ring is Kubernetes in?" }],
    },
    model: "configured",
  },
  {
    name: "rateAnswer",
    fn: mods.assistant.rateAnswer as never,
    feature: "ai_assistant",
    guards: ["ai_assistant"],
    data: { logId: "00000000-0000-4000-8000-000000000001", rating: 1 },
  },
  {
    name: "requestTechInsight",
    fn: mods.insights.requestTechInsight as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { itemId: "t1", lang: "en", requestId: rid },
    model: "configured",
  },
  {
    name: "suggestPlacement",
    fn: mods.classify.suggestPlacement as never,
    feature: "ai_classify",
    guards: ["ai_classify"],
    data: { text: "Kubernetes container orchestration", requestId: rid },
    model: "configured",
  },
  {
    name: "adviseOnRequest",
    fn: mods.advice.adviseOnRequest as never,
    feature: "ai_classify",
    guards: ["ai_classify"],
    data: { id: "00000000-0000-4000-8000-0000000000bb", requestId: rid },
    model: "configured",
  },
  {
    name: "adviseOnDraft",
    fn: mods.advice.adviseOnDraft as never,
    feature: "ai_classify",
    guards: ["ai_classify"],
    data: {
      requestId: rid,
      draft: { kind: "add", name: "Kubernetes", quadrant: "tools", ring: "adopt" },
    },
    model: "configured",
  },
  {
    name: "govAiItemSummary",
    fn: mods.gov.govAiItemSummary as never,
    // Registered with the committee feature; also requires the AI master switch.
    feature: "governance_committee",
    guards: ["ai", "governance_committee"],
    data: { id: "00000000-0000-4000-8000-0000000000cc", requestId: rid },
    model: "configured",
  },
  {
    name: "govAiMinutesDraft",
    fn: mods.gov.govAiMinutesDraft as never,
    feature: "governance_committee",
    guards: ["ai", "governance_committee"],
    data: { meeting: "00000000-0000-4000-8000-0000000000aa", requestId: rid },
    model: "configured",
  },
  {
    name: "govAiImpact",
    fn: mods.gov.govAiImpact as never,
    feature: "governance_committee",
    guards: ["ai", "governance_committee"],
    data: { id: "00000000-0000-4000-8000-0000000000cc", requestId: rid },
    model: "configured",
  },
  {
    name: "checkRequestDraft",
    fn: mods.tools.checkRequestDraft as never,
    feature: "ai_classify",
    guards: ["ai_classify"],
    data: {
      requestId: rid,
      draft: {
        kind: "add",
        name: "Kubernetes",
        quadrant: "tools",
        ring: "adopt",
        description: "Container orchestration",
        opportunities: "",
        reason: "",
        changes: "",
      },
    },
    model: "configured",
  },
  {
    name: "aiExplainMove",
    fn: mods.tools.aiExplainMove as never,
    feature: "ai_analyst",
    guards: ["ai_analyst"],
    data: { requestId: rid, itemId: "t1", toRing: "adopt", aiReason: "Mature", source: "x" },
    model: "configured",
  },
  {
    name: "aiMoveReason",
    fn: mods.tools.aiMoveReason as never,
    feature: "ai_classify",
    guards: ["ai_classify"],
    data: { requestId: rid, itemId: "t1", toRing: "adopt", notes: "Pilot finished" },
    model: "configured",
  },
  {
    name: "aiItemAssist",
    fn: mods.tools.aiItemAssist as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid, itemId: "t1", mode: "gaps" },
    model: "configured",
  },
  {
    name: "aiConsistencyCheck",
    fn: mods.tools.aiConsistencyCheck as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid },
    model: "configured",
  },
  {
    name: "aiExecutiveBriefing",
    fn: mods.tools.aiExecutiveBriefing as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid, days: 90 },
    model: "configured",
  },
  {
    name: "aiSearch",
    fn: mods.tools.aiSearch as never,
    feature: "ai_assistant",
    guards: ["ai_assistant"],
    data: { requestId: rid, q: "Kubernetes container orchestration" },
    model: "configured",
  },
  {
    name: "aiFollowDigest",
    fn: mods.tools.aiFollowDigest as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid, ids: ["t1"] },
    model: "configured",
  },
  {
    name: "aiMapImportColumns",
    fn: mods.tools.aiMapImportColumns as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid, headers: ["Name", "Ring"], sample: [["Kubernetes", "adopt"]] },
    model: "configured",
  },
  {
    name: "proposeRadarChange",
    fn: mods.tools.proposeRadarChange as never,
    feature: "ai_radar_changes",
    guards: ["ai_radar_changes"],
    data: { requestId: rid, text: "Move Kubernetes to trial" },
    model: "configured",
  },
  {
    name: "searchOfficialDocs",
    fn: mods.docs.searchOfficialDocs as never,
    feature: "ai_assistant",
    guards: ["ai_assistant"],
    data: { requestId: rid, question: "What does Kubernetes do?" },
    model: "configured",
  },
  {
    name: "aiCyberBrief",
    fn: mods.work.aiCyberBrief as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid, target: { itemId: "t1" } },
    model: "configured",
  },
  {
    name: "aiOwnerReview",
    fn: mods.work.aiOwnerReview as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid, itemId: "t1" },
    model: "configured",
  },
  {
    name: "aiExitPlan",
    fn: mods.work.aiExitPlan as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid, itemId: "t1" },
    model: "configured",
  },
  {
    name: "aiTriageRequest",
    fn: mods.work.aiTriageRequest as never,
    feature: "ai_classify",
    guards: ["ai_classify"],
    data: { requestId: rid, id: "00000000-0000-4000-8000-0000000000bb" },
    model: "configured",
  },
  {
    name: "aiTextFixes",
    fn: mods.work.aiTextFixes as never,
    feature: "ai_insights",
    guards: ["ai_insights"],
    data: { requestId: rid },
    model: "configured",
  },
  {
    name: "govAiMeetingPrep",
    fn: mods.gov.govAiMeetingPrep as never,
    feature: "governance_committee",
    guards: ["ai", "governance_committee"],
    data: { meeting: "00000000-0000-4000-8000-0000000000aa", requestId: rid },
    model: "configured",
  },
  {
    name: "aiReleaseNotes",
    fn: mods.release.aiReleaseNotes as never,
    feature: "ai_release_notes",
    guards: ["ai_release_notes"],
    data: { requestId: rid, itemId: "t1" },
    model: "configured",
  },
  {
    name: "aiAdrReview",
    fn: mods.arch.aiAdrReview as never,
    feature: "ai_adr_review",
    guards: ["ai_adr_review"],
    data: {
      requestId: rid,
      draft: {
        title: "Use Kubernetes for container hosting",
        context: "Teams run containers on VMs.",
        decision: "We will run all new container workloads on Kubernetes.",
        consequences: "",
        alternatives: "",
      },
    },
    model: "configured",
  },
  {
    name: "aiImpactAnalysis",
    fn: mods.arch.aiImpactAnalysis as never,
    feature: "ai_impact_analysis",
    guards: ["ai_impact_analysis"],
    data: { requestId: rid, itemId: "t1", toRing: "hold" },
    model: "configured",
  },
  {
    name: "aiDuplicateCheck",
    fn: mods.arch.aiDuplicateCheck as never,
    feature: "ai_duplicate_check",
    guards: ["ai_duplicate_check"],
    data: { requestId: rid, target: { name: "Kubernetes", description: "Containers" } },
    model: "configured",
  },
  {
    name: "aiRequestWriter",
    fn: mods.arch.aiRequestWriter as never,
    feature: "ai_request_writer",
    guards: ["ai_request_writer"],
    data: { requestId: rid, kind: "add", notes: "We want Kubernetes for our container platform." },
    model: "configured",
  },
  {
    name: "aiCommitteeQuestions",
    fn: mods.arch.aiCommitteeQuestions as never,
    feature: "ai_committee_questions",
    guards: ["ai_committee_questions"],
    data: { requestId: rid, techRequestId: "00000000-0000-4000-8000-0000000000bb" },
    model: "configured",
  },
  {
    name: "aiOwnerSuggestion",
    fn: mods.arch.aiOwnerSuggestion as never,
    feature: "ai_owner_suggestion",
    guards: ["ai_owner_suggestion"],
    data: { requestId: rid, itemId: "t1" },
    model: "configured",
  },
  {
    name: "aiBuildReport",
    fn: mods.views.aiBuildReport as never,
    feature: "ai_report_builder",
    guards: ["ai_report_builder"],
    data: { requestId: rid, prompt: "Hold technologies with their alternatives" },
    model: "configured",
  },
  {
    name: "aiBuildDashboard",
    fn: mods.views.aiBuildDashboard as never,
    feature: "ai_dashboard_builder",
    guards: ["ai_dashboard_builder"],
    data: { requestId: rid, prompt: "Technologies per ring as a chart" },
    model: "configured",
  },
  {
    name: "runMonthlyReviewNow",
    fn: mods.insights.runMonthlyReviewNow as never,
    feature: "ai_monthly_review",
    guards: ["ai_monthly_review"],
    data: { requestId: rid },
    model: "configured",
  },
];
const AI = ENTRIES.filter((e) => e.model);
// Every AI entry point calls the admin-configured provider model.
const calledModel = (_e: Entry) => S.configuredModel;
const begins = () => S.admin.filter((c) => c.fn.startsWith("ai_begin"));
const finishes = () => S.admin.filter((c) => c.fn === "ai_finish_observed");
const admittedModel = (c: Call) => (c.args["_model"] as string | undefined) ?? S.configuredModel;

describe("a. registration", () => {
  test.each(ENTRIES.map((e) => [e.name, e] as const))("%s", (name, e) => {
    const f = FEATURES.find((x) => x.key === e.feature)!;
    expect(f.serverFns).toContain(name);
    if (e.feature.startsWith("ai_")) {
      expect(f.group).toBe("ai");
      expect(f.dependsOn).toEqual(["ai"]);
    }
  });
  test("monthly review cron route is registered and is the real route file", () => {
    expect(FEATURES.find((f) => f.key === "ai_monthly_review")!.jobs).toEqual([
      "/api/public/jobs/ai-monthly-review",
    ]);
    expect(cron.path).toBe("/api/public/jobs/ai-monthly-review");
  });
});

describe("b. guards", () => {
  test.each(ENTRIES.map((e) => [e.name, e] as const))(
    "%s: auth first, then its own feature guard(s)",
    async (_n, e) => {
      expect(e.fn.middleware[0]).toBe(requireSupabaseAuth);
      // Run only the remaining real middleware; feature_allowed reveals the exact keys guarded.
      for (const m of e.fn.middleware.slice(1))
        await m.server({ context: ctx, data: {}, next: async () => ({}) });
      expect(S.guardKeys).toEqual(e.guards);
    },
  );

  test.each(ENTRIES.map((e) => [e.name, e] as const))(
    "%s: signed-out visitor is refused before any AI spend",
    async (_n, e) => {
      await expect(invoke(e.fn, e.data, false)).rejects.toThrow("Unauthorized");
      expect(S.admin).toEqual([]);
      expect(S.fetched).toEqual([]);
    },
  );

  test.each(
    ENTRIES.flatMap((e) => e.guards.map((g) => [`${e.name} with ${g} off`, e, g] as const)),
  )("%s is refused before any AI spend", async (_n, e, g) => {
    S.disabled.add(g);
    await expect(invoke(e.fn, e.data)).rejects.toThrow("feature_disabled");
    expect(begins()).toEqual([]);
    expect(S.fetched).toEqual([]);
  });

  test("cron: no secret → 401, disabled → skipped, both without AI spend", async () => {
    const post = cron.options.server.handlers.POST;
    const anon = await post({ request: new Request("https://x.test/job", { method: "POST" }) });
    expect(anon.status).toBe(401);
    S.disabled.add("ai_monthly_review");
    const off = await post({
      request: new Request("https://x.test/job", {
        method: "POST",
        headers: { authorization: "Bearer cron-secret-test" },
      }),
    });
    expect(await off.json()).toEqual({ success: true, skipped: "feature_disabled" });
    expect(S.admin).toEqual([]);
    expect(S.fetched).toEqual([]);
  });
});

describe("c+d. budgeted provider call, usage recorded once per reservation", () => {
  test.each(AI.map((e) => [e.name, e] as const))(
    "%s: success → admission names the called model, one ok usage row with reported tokens",
    async (_n, e) => {
      const r = (await invoke(e.fn, e.data)) as { ok: boolean; error?: string };
      expect(r).toMatchObject({ ok: true });
      expect(S.fetched.length).toBeGreaterThan(0);
      expect(new Set(S.calledModels)).toEqual(new Set([calledModel(e)]));
      expect(begins().length).toBeGreaterThan(0);
      expect(begins().map(admittedModel)).toEqual(begins().map(() => calledModel(e)));
      // One settlement per reservation; every provider call happened inside one.
      expect(finishes().length).toBe(begins().length);
      for (const f of finishes()) {
        expect(f.args["_status"]).toBe("ok");
        expect(f.args["_estimated"]).toBe(false);
      }
      const fetchesPerJob = S.fetched.length / begins().length;
      expect(finishes()[0]!.args["_tokens_in"]).toBe(11 * fetchesPerJob);
      expect(finishes()[0]!.args["_tokens_out"]).toBe(7 * fetchesPerJob);
    },
  );

  test.each(AI.map((e) => [e.name, e] as const))(
    "%s: missing token counts → one row, estimated and flagged, never zero",
    async (_n, e) => {
      S.provider = "nousage";
      await invoke(e.fn, e.data);
      expect(begins().length).toBeGreaterThan(0);
      expect(finishes().length).toBe(begins().length);
      for (const f of finishes()) {
        expect(f.args["_estimated"]).toBe(true);
        expect(f.args["_tokens_in"] as number).toBeGreaterThan(0);
        expect(f.args["_tokens_out"] as number).toBeGreaterThan(0);
      }
    },
  );

  test.each(AI.map((e) => [e.name, e] as const))(
    "%s: provider failure → refused, still exactly one error row",
    async (_n, e) => {
      S.provider = "fail";
      const r = (await invoke(e.fn, e.data)) as { ok: boolean };
      if (e.name !== "runMonthlyReviewNow") expect(r.ok).toBe(false);
      // A failed job stops the run: one reservation, one settlement.
      expect(begins().length).toBe(1);
      expect(finishes().length).toBe(1);
      expect(finishes()[0]!.args["_status"]).toBe("error");
      expect(finishes()[0]!.args["_error"]).toBe("http_500");
    },
  );
});

describe("e. scheduled runs record the model they call", () => {
  test("cron run is admitted as a scheduled service and names the configured model it calls", async () => {
    const post = cron.options.server.handlers.POST;
    await post({
      request: new Request("https://x.test/job", {
        method: "POST",
        headers: { authorization: "Bearer cron-secret-test" },
      }),
    });
    expect(begins().length).toBeGreaterThan(0);
    expect(
      begins().every((c) => c.fn === "ai_begin_attributed" && c.args["_scheduled"] === true),
    ).toBe(true);
    // The scheduled admission must NAME the model the job actually sends, so the usage log
    // records that model instead of re-reading the configured one inside the database.
    expect(begins().every((c) => c.args["_model"] === S.configuredModel)).toBe(true);
    expect(new Set(S.calledModels)).toEqual(new Set([S.configuredModel]));
    expect(finishes().length).toBe(begins().length);
  });
});

describe("work helpers refuse people without the right role, before any AI spend", () => {
  const cases: [string, string, string[], Record<string, unknown>][] = [
    [
      "aiCyberBrief",
      "Only Cybersecurity approvers",
      ["is_cyber_approver"],
      { target: { itemId: "t1" } },
    ],
    ["aiOwnerReview", "Only the technology's owner", ["can_edit_items"], { itemId: "t1" }],
    ["aiExitPlan", "Only the technology's owner", ["can_edit_items"], { itemId: "t1" }],
    [
      "aiTriageRequest",
      "Admins only",
      ["is_active_admin"],
      { id: "00000000-0000-4000-8000-0000000000bb" },
    ],
    ["aiTextFixes", "Only editors and admins", ["can_edit_items"], {}],
  ];
  test.each(cases)("%s", async (name, msg, rpcs, data) => {
    for (const r of rpcs) S.denied.add(r);
    const fn = (mods.work as unknown as Record<string, Fn>)[name]!;
    const r = (await invoke(fn, { requestId: rid, ...data })) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain(msg);
    expect(begins()).toEqual([]);
    expect(S.fetched).toEqual([]);
  });
});

test("release-notes summary refuses people who may not edit the technology, before any AI spend", async () => {
  S.denied.add("lifecycle_can_edit");
  const r = (await invoke(mods.release.aiReleaseNotes as never, {
    requestId: rid,
    itemId: "t1",
  })) as {
    ok: boolean;
    error?: string;
  };
  expect(r.ok).toBe(false);
  expect(r.error).toContain("owner, its section editors and admins");
  expect(begins()).toEqual([]);
  expect(S.fetched).toEqual([]);
});

test("the technology's owner may prepare its review without being an editor", async () => {
  S.denied.add("can_edit_items");
  const row = tables["technology_stewardship"]![0] as { owner_user_id: string | null };
  row.owner_user_id = ctx.userId;
  try {
    const r = (await invoke(mods.work.aiOwnerReview as never, {
      requestId: rid,
      itemId: "t1",
    })) as {
      ok: boolean;
    };
    expect(r.ok).toBe(true);
  } finally {
    row.owner_user_id = null;
  }
});

describe("architecture assistants", () => {
  const arch = mods.arch as unknown as Record<string, Fn>;
  const cases: [string, string, string[], Record<string, unknown>][] = [
    [
      "aiImpactAnalysis",
      "Only the technology's owner",
      ["can_edit_items"],
      { itemId: "t1", toRing: "hold" },
    ],
    [
      "aiCommitteeQuestions",
      "Only committee members and admins",
      ["gov_can_read", "is_active_admin"],
      { techRequestId: "00000000-0000-4000-8000-0000000000bb" },
    ],
    ["aiOwnerSuggestion", "Admins only", ["is_active_admin"], { itemId: "t1" }],
  ];
  test.each(cases)(
    "%s refuses the wrong role before any AI spend",
    async (name, msg, rpcs, data) => {
      for (const r of rpcs) S.denied.add(r);
      const r = (await invoke(arch[name]!, { requestId: rid, ...data })) as {
        ok: boolean;
        error?: string;
      };
      expect(r.ok).toBe(false);
      expect(r.error).toContain(msg);
      expect(begins()).toEqual([]);
      expect(S.fetched).toEqual([]);
    },
  );

  test.each([
    ["aiImpactAnalysis", { itemId: "t1", toRing: "hold" }],
    ["aiDuplicateCheck", { target: { name: "Kubernetes", description: "" } }],
    ["aiOwnerSuggestion", { itemId: "t1" }],
  ] as const)("%s keeps its recorded facts when the provider fails", async (name, data) => {
    S.provider = "fail";
    const r = (await invoke(arch[name]!, { requestId: rid, ...data })) as {
      ok: boolean;
      facts?: unknown;
    };
    expect(r.ok).toBe(false);
    expect(r.facts).toBeTruthy();
    expect(finishes()).toHaveLength(1);
  });

  test("impact facts list the related technology without AI", async () => {
    S.provider = "fail";
    const r = (await invoke(arch["aiImpactAnalysis"]!, {
      requestId: rid,
      itemId: "t1",
      toRing: "hold",
    })) as { facts: { relations: { with: string }[] } };
    expect(r.facts.relations.map((x) => x.with)).toEqual(["Terraform"]);
  });

  test("a move to the current ring is refused before any AI spend", async () => {
    const r = (await invoke(arch["aiImpactAnalysis"]!, {
      requestId: rid,
      itemId: "t1",
      toRing: "adopt",
    })) as { ok: boolean; error?: string };
    expect(r).toEqual({ ok: false, error: "The technology is already in that ring." });
    expect(begins()).toEqual([]);
  });

  test("duplicate matches the AI invents are dropped", async () => {
    const r = (await invoke(arch["aiDuplicateCheck"]!, {
      requestId: rid,
      target: { name: "Kubernetes", description: "" },
    })) as { ok: true; value: { ai: { matches: { name: string }[] } } };
    expect(r.value.ai.matches.map((m) => m.name)).toEqual(["Kubernetes"]);
  });

  test("nothing similar → no AI call and no usage", async () => {
    const r = (await invoke(arch["aiDuplicateCheck"]!, {
      requestId: rid,
      target: { name: "Quantum ledger", description: "Something unrelated" },
    })) as { ok: boolean; value?: { ai: { verdict: string } } };
    expect(r.ok).toBe(true);
    expect(r.value?.ai.verdict).toBe("distinct");
    expect(begins()).toEqual([]);
    expect(S.fetched).toEqual([]);
  });

  test("request writer maps the section name to its id", async () => {
    const r = (await invoke(arch["aiRequestWriter"]!, {
      requestId: rid,
      kind: "add",
      notes: "We want Kubernetes for our container platform.",
    })) as { ok: true; value: { quadrant: string; ring: string } };
    expect(r.value).toMatchObject({ quadrant: "tools", ring: "trial" });
  });

  test("owner suggestion never sends account ids to the provider", async () => {
    const bodies: string[] = [];
    const prev = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (String(input).includes("chat/completions")) bodies.push(String(init?.body));
      return prev(input as never, init);
    }) as typeof fetch;
    const r = (await invoke(arch["aiOwnerSuggestion"]!, { requestId: rid, itemId: "t1" })) as {
      ok: boolean;
      value?: { facts: { candidates: { userId: string }[] } };
    };
    expect(r.ok).toBe(true);
    expect(r.value?.facts.candidates.map((c) => c.userId)).toEqual([
      "22222222-2222-4222-8222-222222222222",
    ]);
    expect(bodies.length).toBe(1);
    expect(bodies[0]).not.toContain("22222222-2222-4222-8222-222222222222");
    expect(bodies[0]).toContain("Candidate 1");
  });
});

describe("AI report and dashboard builder", () => {
  test("the reply is a validated spec run over the caller's own rows, not data sent to AI", async () => {
    const r = (await invoke(mods.views.aiBuildDashboard as never, {
      requestId: rid,
      prompt: "Technologies per ring as a chart",
    })) as { ok: boolean; value: { result: { blocks: { points: unknown[] }[] } } };
    expect(r.ok).toBe(true);
    expect(r.value.result.blocks[0]!.points).toEqual([
      { label: "adopt", values: [1] },
      { label: "trial", values: [1] },
    ]);
    const body = JSON.stringify(S.admin);
    expect(body).not.toContain("Terraform");
  });
  test("an invalid AI spec is refused after the budgeted call settles", async () => {
    const saved = SCHEMA_REPLY["dashboard_view_spec"]!;
    SCHEMA_REPLY["dashboard_view_spec"] = JSON.stringify({
      ...JSON.parse(saved),
      blocks: [{ ...JSON.parse(saved).blocks[0], groupBy: ["description"] }],
    });
    try {
      const r = (await invoke(mods.views.aiBuildDashboard as never, {
        requestId: rid,
        prompt: "Technologies per description",
      })) as { ok: boolean; error: string };
      expect(r.ok).toBe(false);
      expect(r.error).toContain("could not build");
      expect(finishes()).toHaveLength(1);
    } finally {
      SCHEMA_REPLY["dashboard_view_spec"] = saved;
    }
  });
  test("re-running a stored spec never calls the AI", async () => {
    const spec = JSON.parse(SCHEMA_REPLY["report_view_spec"]!);
    const r = (await invoke(mods.views.runAiReport as never, { spec })) as { ok: boolean };
    expect(r.ok).toBe(true);
    expect(begins()).toEqual([]);
    expect(S.fetched).toEqual([]);
  });
});
