import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { requireAuthRate } from "./auth-rate.server";
import { isActiveAdminCaller } from "./admin-guard";
import { typedRpc } from "./typed-rpc";
import type { ToolResult } from "./ai-tools";
import type { RadarItem } from "./radar-types";
import {
  ADR_REVIEW_SCHEMA,
  COMMITTEE_QUESTIONS_SCHEMA,
  DUPLICATE_ADVICE_SCHEMA,
  IMPACT_ADVICE_SCHEMA,
  OWNER_ADVICE_SCHEMA,
  REQUEST_WRITER_SCHEMA,
  adrText,
  anonymousCandidates,
  cleanDraftSuggestion,
  duplicateCandidates,
  impactFacts,
  knownMatches,
  ownerCandidates,
  type AdrReview,
  type CommitteeQuestions,
  type DuplicateAdvice,
  type DuplicateCandidate,
  type FactsResult,
  type ImpactAdvice,
  type ImpactFacts,
  type OwnerAdvice,
  type OwnerCandidate,
  type OwnerFacts,
  type RequestDraftSuggestion,
} from "./ai-architecture";
import { riyadhToday } from "./riyadh-date";
import { readAll } from "./read-all";

/**
 * AI architecture assistants. Same rules as ai-tools/ai-work (docs/agents/ai.md root-19b/19c):
 * signed in, behind the assistant's own switch (off by default), rate keyed `ai:<name>`, one
 * budgeted `runJsonAi` call through `runTool` (account check, scope guard on typed text, daily
 * limit), unstored advisory reply. Extra context is read with the caller's own session, so a reply
 * never draws on rows the caller could not open. People's ids and emails never reach the model.
 */

const requestId = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[\w-]+$/);
const itemId = z.string().trim().min(1).max(200);
const ringSchema = z.enum(["adopt", "trial", "assess", "hold"]);
const text = (max: number) => z.string().trim().max(max);
type Db = import("@supabase/supabase-js").SupabaseClient;
type Ctx = { supabase: Db; userId: string };
const deny = (error: string) => ({ ok: false as const, error });

async function rpcTrue(ctx: Ctx, fn: "can_edit_items" | "is_active_admin" | "gov_can_read") {
  const { data } =
    fn === "gov_can_read"
      ? await typedRpc(ctx.supabase, fn, { _u: ctx.userId })
      : await typedRpc(ctx.supabase, fn, { _user_id: ctx.userId });
  return data === true;
}
/** The system account used by scheduled AI jobs (same id as monthly-review.server.ts). */
const SYSTEM_USER = "00000000-0000-0000-0000-000000000000";
type Relation = { target: string; type: string; note?: string };
const relationsOf = (v: unknown): Relation[] => (Array.isArray(v) ? (v as Relation[]) : []);

/** Public decision log (decision text only, never votes or people); empty when unavailable. */
async function decisions(db: Db, technology: string | null) {
  try {
    const { data, error } = await typedRpc(db, "gov_public_decisions", {
      ...(technology ? { _technology: technology } : {}),
    });
    if (error || !Array.isArray(data)) return [];
    return data.slice(0, 40).map((d) => ({
      ref: `GOV-${d.ref}`,
      title: d.title,
      ring: d.proposed_ring,
      outcome: d.outcome,
      decision: String(d.decision ?? "").slice(0, 400),
      conditions: String(d.conditions ?? "").slice(0, 200),
      decided: String(d.decided_at ?? "").slice(0, 10),
    }));
  } catch {
    return [];
  }
}

// ---------- 1. ADR review ----------
export const aiAdrReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_adr_review")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        draft: z.object({
          title: text(200).min(3),
          context: text(4000),
          decision: text(4000).min(20),
          consequences: text(4000),
          alternatives: text(4000),
        }),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<AdrReview>> => {
    await requireAuthRate(context.userId, "ai:aiAdrReview");
    const { loadRadarContext, catalog, runTool } = await import("./ai-tools.server");
    const [ctx, past] = await Promise.all([
      loadRadarContext(context.supabase),
      decisions(context.supabase, null),
    ]);
    const draft = adrText(data.draft);
    return runTool<AdrReview>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "adr_review",
      schema: ADR_REVIEW_SCHEMA,
      userText: draft,
      names: ctx.items.map((i) => i.name),
      instructions:
        "Review this draft architecture decision record (ADR) against the radar and the committee's earlier decisions. " +
        "verdict: sound when it is complete and fits the radar; needs_work when sections are thin or reasons are missing; conflicts when it chooses something on Hold, ignores an Adopt default for the same need, or contradicts an earlier decision. " +
        "summary: 2-3 sentences. conflicts: each technology (exact radar name) the ADR clashes with and why. " +
        "relatedDecisions: earlier decisions it should cite (reference and one line). missing: what a reviewer would still ask for (options considered, cost, security, exit plan, owner). " +
        "suggestions: up to 6 concrete edits. Use only the facts given and general knowledge; never invent decisions.\n" +
        `Radar:\n${catalog(ctx)}\nEarlier decisions:\n${JSON.stringify(past)}`,
      input: JSON.stringify({ adr: data.draft }),
    });
  });

// ---------- 2. Ring-move impact ----------
export const aiImpactAnalysis = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_impact_analysis")])
  .validator((d: unknown) => z.object({ requestId, itemId, toRing: ringSchema }).parse(d))
  .handler(async ({ data, context }): Promise<FactsResult<ImpactFacts, ImpactAdvice>> => {
    await requireAuthRate(context.userId, "ai:aiImpactAnalysis");
    const db = context.supabase;
    const { data: own } = await db
      .from("technology_stewardship")
      .select("owner_user_id")
      .eq("item_id", data.itemId)
      .maybeSingle();
    const isOwner = own?.owner_user_id != null && own.owner_user_id === context.userId;
    if (!isOwner && !(await rpcTrue(context, "can_edit_items")))
      return deny("Only the technology's owner, editors and admins can use this.");
    const { loadRadarContext, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(db);
    const item = ctx.items.find((i) => i.id === data.itemId);
    if (!item) return deny("Technology not found.");
    if (item.ring === data.toRing) return deny("The technology is already in that ring.");
    const [teams, requests, stew] = await Promise.all([
      db.from("team_usage").select("status,teams(name)").eq("item_id", item.id).limit(100),
      db
        .from("technology_requests")
        .select("kind,status,created_at")
        .eq("item_id", item.id)
        .order("created_at", { ascending: false })
        .limit(30),
      readAll(
        (from, to) =>
          db
            .from("technology_stewardship")
            .select("item_id,relations")
            .order("item_id")
            .range(from, to),
        2000,
      ),
    ]);
    const facts = impactFacts({
      item: item as RadarItem & { ring: ImpactFacts["fromRing"] },
      toRing: data.toRing,
      items: ctx.items,
      teams: (teams.data ?? []) as unknown as { status: string; teams: { name: string } | null }[],
      requests: (requests.data ?? []) as { kind: string; status: string; created_at: string }[],
      stewardship: (stew.data ?? []) as { item_id: string; relations: unknown }[],
    });
    const r = await runTool<ImpactAdvice>({
      db,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "ring_impact",
      schema: IMPACT_ADVICE_SCHEMA,
      instructions:
        `Assess the impact of moving this technology from ${facts.fromRing} to ${facts.toRing}. Use only the facts given. ` +
        "summary: 2-3 sentences. severity: high when teams use it in production or other technologies depend on it and the move is to Hold; low when nothing recorded depends on it. " +
        "affected: each team, open request and related technology from the facts, with how the move affects it (exact names from the facts only). " +
        "actions: up to 6 next steps (tell the teams, plan a replacement, update related technologies, answer open requests). risks: up to 4. " +
        "When the facts are empty, say that nothing recorded on the radar depends on it and that teams may still use it unrecorded.",
      input: JSON.stringify({ technology: itemFacts(item), impact: facts }),
    });
    return r.ok
      ? { ok: true, value: { facts, ai: r.value } }
      : { ok: false, error: r.error, facts };
  });

// ---------- 3. Duplicate detector ----------
export const aiDuplicateCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_duplicate_check")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        target: z.union([
          z.object({ name: text(150).min(2), description: text(5000) }),
          z.object({ techRequestId: z.string().uuid() }),
        ]),
      })
      .parse(d),
  )
  .handler(
    async ({ data, context }): Promise<FactsResult<DuplicateCandidate[], DuplicateAdvice>> => {
      await requireAuthRate(context.userId, "ai:aiDuplicateCheck");
      const db = context.supabase;
      let draft: { name: string; description: string };
      let skipRequest: string | null = null;
      if ("techRequestId" in data.target) {
        const { data: req } = await db
          .from("technology_requests")
          .select("id,payload")
          .eq("id", data.target.techRequestId)
          .maybeSingle();
        if (!req) return deny("Request not found.");
        const p = (req.payload ?? {}) as Record<string, unknown>;
        draft = {
          name: String(p["name"] ?? "").slice(0, 150),
          description: String(p["description"] ?? "").slice(0, 5000),
        };
        if (!draft.name.trim()) return deny("This request has no technology name to compare.");
        skipRequest = req.id as string;
      } else draft = data.target;
      const { loadRadarContext, runTool } = await import("./ai-tools.server");
      const [ctx, open] = await Promise.all([
        loadRadarContext(db),
        db
          .from("technology_requests")
          .select("id,status,payload")
          .is("published_at", null)
          .limit(200),
      ]);
      const requests = ((open.data ?? []) as { id: string; status: string; payload: unknown }[])
        .filter((o) => o.id !== skipRequest && !["rejected", "withdrawn"].includes(o.status))
        .map((o) => {
          const p = (o.payload ?? {}) as Record<string, unknown>;
          return { name: String(p["name"] ?? ""), description: String(p["description"] ?? "") };
        });
      const facts = duplicateCandidates(draft, ctx.items, requests);
      if (!facts.length)
        // Nothing similar by name or description: no AI call is needed (and none is spent).
        return {
          ok: true,
          value: {
            facts,
            ai: {
              verdict: "distinct",
              summary: "No similar technology or open request was found.",
              matches: [],
            },
          },
        };
      const r = await runTool<DuplicateAdvice>({
        db,
        userId: context.userId,
        requestId: data.requestId,
        schemaName: "duplicate_check",
        schema: DUPLICATE_ADVICE_SCHEMA,
        userText: `${draft.name}\n${draft.description}`,
        names: ctx.items.map((i) => i.name),
        instructions:
          "Decide whether a proposed technology duplicates or overlaps technologies already on the radar or in open requests. " +
          "Candidates were found by name and description similarity; judge what each one actually does. " +
          "verdict: duplicate when one candidate is the same product (another name, edition or version); overlap when one covers the same need; distinct otherwise. " +
          "summary: 1-2 sentences. matches: only candidates from the list (exact names) with relation same, overlapping or related and one sentence why. " +
          "Use general knowledge of the products; never invent radar entries.",
        input: JSON.stringify({ proposed: draft, candidates: facts }),
      });
      if (!r.ok) return { ok: false, error: r.error, facts };
      const matches = knownMatches(
        r.value.matches ?? [],
        facts.map((f) => f.name),
      );
      return { ok: true, value: { facts, ai: { ...r.value, matches } } };
    },
  );

// ---------- 4. Request-writing assistant ----------
export const aiRequestWriter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_request_writer")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        kind: z.enum(["add", "move"]),
        itemId: itemId.optional(),
        notes: text(4000).min(15),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<RequestDraftSuggestion>> => {
    await requireAuthRate(context.userId, "ai:aiRequestWriter");
    const { loadRadarContext, catalog, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const current = data.itemId ? ctx.items.find((i) => i.id === data.itemId) : undefined;
    if (data.kind === "move" && !current) return deny("Choose the technology to move.");
    const r = await runTool<RequestDraftSuggestion>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "request_writer",
      schema: REQUEST_WRITER_SCHEMA,
      userText: data.notes,
      names: ctx.items.map((i) => i.name),
      instructions:
        `Turn the requester's rough notes into a clear, complete technology request (${data.kind === "add" ? "add a new technology" : "move an existing technology to another ring"}). ` +
        "Keep their facts; do not invent facts about the organisation, teams, cost or contracts. Where something is unknown write [to confirm: …] in the text and list it in stillMissing. " +
        "name: the product's usual name. quadrant: one section id from the list. ring: the ring the requester asks for (assess when unclear). " +
        "description: what it is, 2-4 sentences. opportunities: how the organisation would use it and which teams. reason: why now, evidence (pilot, benchmark, incident) and what changes. " +
        "stillMissing: up to 6 things a reviewer will ask for (licence and cost, data handled, security review, owner, alternatives on the radar, exit plan). " +
        `Sections: ${JSON.stringify(ctx.categories.map((c) => ({ id: c.id, name: c.name })))}\nRadar:\n${catalog(ctx, 250)}`,
      input: JSON.stringify({
        notes: data.notes,
        technology: current ? itemFacts(current) : null,
      }),
    });
    if (!r.ok) return r;
    const value = cleanDraftSuggestion(r.value, ctx.categories);
    // A move keeps the technology it is about; the AI cannot rename or re-file it.
    return {
      ok: true,
      value: current ? { ...value, name: current.name, quadrant: current.quadrant } : value,
    };
  });

// ---------- 5. Committee question prep ----------
export const aiCommitteeQuestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_committee_questions")])
  .validator((d: unknown) => z.object({ requestId, techRequestId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<CommitteeQuestions>> => {
    await requireAuthRate(context.userId, "ai:aiCommitteeQuestions");
    const [reader, admin] = await Promise.all([
      rpcTrue(context, "gov_can_read"),
      rpcTrue(context, "is_active_admin"),
    ]);
    if (!reader && !admin) return deny("Only committee members and admins can use this.");
    const db = context.supabase;
    const { data: req } = await db
      .from("technology_requests")
      .select("kind,item_id,payload,status,stage")
      .eq("id", data.techRequestId)
      .maybeSingle();
    if (!req) return deny("Request not found.");
    const { loadRadarContext, catalog, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(db);
    const existing = req.item_id ? ctx.items.find((i) => i.id === req.item_id) : undefined;
    const p = (req.payload ?? {}) as Record<string, unknown>;
    const pick = (k: string) => String(p[k] ?? "").slice(0, 3000);
    const [stew, past] = await Promise.all([
      existing
        ? db
            .from("technology_stewardship")
            .select("relations,criticality")
            .eq("item_id", existing.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      decisions(db, existing?.id ?? null),
    ]);
    const s = stew.data as { relations: unknown; criticality: string } | null;
    const facts = {
      request: {
        type: req.kind,
        status: req.status,
        stage: req.stage,
        name: pick("name"),
        section: pick("quadrant"),
        ring: pick("ring"),
        fromRing: pick("fromRing"),
        description: pick("description"),
        useAtCompany: pick("opportunities"),
        reason: pick("reason"),
        department: pick("department"),
      },
      current: existing ? itemFacts(existing) : null,
      criticality: s?.criticality ?? "unknown",
      relations: relationsOf(s?.relations).map((r) => ({
        type: r.type,
        with: ctx.items.find((i) => i.id === r.target)?.name ?? r.target,
      })),
      earlierDecisions: existing ? past : [],
    };
    return runTool<CommitteeQuestions>({
      db,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "committee_questions",
      schema: COMMITTEE_QUESTIONS_SCHEMA,
      instructions:
        "Prepare the questions a technology governance committee should ask about this request before it votes. " +
        "summary: 1-2 sentences on what is being asked. questions: 6-12 specific questions, each with a theme (fit, security, cost, architecture, operations, people, exit) and one line on why it matters here; " +
        "ask about what the request leaves out or what overlaps with radar technologies (exact names), not generic checklists. " +
        "missingEvidence: evidence the requester should bring (pilot results, cost, security review, owner, exit plan). Use only the facts given; the committee decides.\n" +
        `Radar:\n${catalog(ctx)}`,
      input: JSON.stringify(facts),
    });
  });

// ---------- 6. Owner suggestion ----------
export const aiOwnerSuggestion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_owner_suggestion")])
  .validator((d: unknown) => z.object({ requestId, itemId }).parse(d))
  .handler(async ({ data, context }): Promise<FactsResult<OwnerFacts, OwnerAdvice>> => {
    await requireAuthRate(context.userId, "ai:aiOwnerSuggestion");
    // Owners are assigned by admins (technology_owner_set); only they see who did what.
    if (!(await isActiveAdminCaller(context, "ai_owner_suggestion"))) return deny("Admins only.");
    const db = context.supabase;
    const { loadRadarContext, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(db);
    const item = ctx.items.find((i) => i.id === data.itemId);
    if (!item) return deny("Technology not found.");
    const [edits, reqs, stew, usage, owners] = await Promise.all([
      db
        .from("radar_change_events")
        .select("actor,created_at")
        .eq("item_id", item.id)
        .order("created_at", { ascending: false })
        .limit(200),
      db.from("technology_requests").select("user_id").eq("item_id", item.id).limit(100),
      readAll(
        (from, to) =>
          db
            .from("technology_stewardship")
            .select("item_id,owner_user_id,owner_team,relations")
            .order("item_id")
            .range(from, to),
        2000,
      ),
      db.from("team_usage").select("team_id").eq("item_id", item.id).limit(100),
      typedRpc(db, "team_owners_admin"),
    ]);
    type Stew = {
      item_id: string;
      owner_user_id: string | null;
      owner_team: string;
      relations: unknown;
    };
    const rows = (stew.data ?? []) as Stew[];
    const mine = rows.find((r) => r.item_id === item.id);
    const related = new Set([
      ...relationsOf(mine?.relations).map((r) => r.target),
      ...rows
        .filter((r) => relationsOf(r.relations).some((x) => x.target === item.id))
        .map((r) => r.item_id),
    ]);
    const teamIds = new Set(((usage.data ?? []) as { team_id: string }[]).map((u) => u.team_id));
    const ranked = ownerCandidates(
      {
        itemId: item.id,
        edits: (edits.data ?? []) as { actor: string | null; created_at: string }[],
        requests: (reqs.data ?? []) as { user_id: string | null }[],
        relatedOwners: rows.filter((r) => related.has(r.item_id)).map((r) => r.owner_user_id),
        teamOwners: (Array.isArray(owners.data)
          ? (owners.data as { team_id: string; owner_user_id: string | null }[])
          : []
        )
          .filter((o) => teamIds.has(o.team_id))
          .map((o) => o.owner_user_id),
        exclude: [SYSTEM_USER, mine?.owner_user_id ?? null],
      },
      riyadhToday(),
    );
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const candidates: OwnerCandidate[] = await Promise.all(
      ranked.map(async (c) => {
        let email = "";
        try {
          const { data: u } = await supabaseAdmin.auth.admin.getUserById(c.userId);
          email = u?.user?.email ?? "";
        } catch {
          // Fail soft: the admin still sees the signals and can search the account.
        }
        return { ...c, email };
      }),
    );
    const facts: OwnerFacts = {
      technology: item.name,
      currentOwner: !!mine?.owner_user_id,
      candidates,
    };
    if (!candidates.length)
      return {
        ok: true,
        value: {
          facts,
          ai: {
            summary:
              "No past activity points to a likely owner. Ask the section's editors or the teams using it.",
            picks: [],
            ownerTeam: "",
          },
        },
      };
    const r = await runTool<OwnerAdvice>({
      db,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "owner_suggestion",
      schema: OWNER_ADVICE_SCHEMA,
      instructions:
        "Suggest who should own (steward) this technology, from the anonymous candidates and their past activity. " +
        "picks: up to 3 candidates by their exact label (for example 'Candidate 1'), best first, each with one sentence why based on the counts. " +
        "Prefer people who own related technologies or teams using it and who edited it recently. " +
        "ownerTeam: a team name from the facts that should co-own it, or an empty string. summary: one or two sentences. An admin decides.",
      input: JSON.stringify({
        technology: itemFacts(item),
        teamsUsing: item.teamsUsing ?? "",
        ownerTeams: rows
          .filter((r) => related.has(r.item_id) && r.owner_team)
          .map((r) => r.owner_team)
          .slice(0, 10),
        candidates: anonymousCandidates(candidates),
      }),
    });
    return r.ok
      ? { ok: true, value: { facts, ai: r.value } }
      : { ok: false, error: r.error, facts };
  });
