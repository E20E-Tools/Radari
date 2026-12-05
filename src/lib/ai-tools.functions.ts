import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { requireAuthRate } from "./auth-rate.server";
import { typedRpc } from "./typed-rpc";
import {
  BRIEFING_SCHEMA,
  CONSISTENCY_SCHEMA,
  DIGEST_SCHEMA,
  DRAFT_CHECK_SCHEMA,
  GAP_SCHEMA,
  MAPPING_SCHEMA,
  MOVE_EXPLAIN_SCHEMA,
  MOVE_REASON_SCHEMA,
  PROPOSAL_SCHEMA,
  REVIEW_SCHEMA,
  SEARCH_SCHEMA,
  type AiSearchResult,
  type Briefing,
  type ChangeProposal,
  type ColumnMapping,
  type ConsistencyIssue,
  type DraftCheck,
  type FollowDigest,
  type GapDrafts,
  type MoveExplanation,
  type MoveReasonDraft,
  type ReviewNote,
  type ToolResult,
} from "./ai-tools";
import { MISSING_INFO_OPTIONS } from "./requests";
import { riyadhToday } from "./riyadh-date";

/**
 * AI tools: advisory helpers for requests, radar content, reports and Archy.
 * Each is signed-in only, behind its own AI service switch, rate limited, and returns an unstored
 * draft. Saving anything still goes through the normal, permission-checked screens.
 */

const requestId = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[\w-]+$/);
const text = (max: number) => z.string().trim().max(max);
type Ctx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

/** Admin-only AI tools use the shared guard (live-session check + audited denial). */
async function isAdmin(ctx: Ctx) {
  const { isActiveAdminCaller } = await import("./admin-guard");
  return isActiveAdminCaller(ctx, "ai_admin_tool");
}
async function canEdit(ctx: Ctx) {
  const { data } = await typedRpc(ctx.supabase, "can_edit_items", { _user_id: ctx.userId });
  return data === true;
}
const deny = (error: string) => ({ ok: false as const, error });

// ---------- 1 + 3. Request draft check ----------
export const checkRequestDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_classify")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        draft: z.object({
          kind: z.enum(["add", "move", "edit", "remove"]),
          name: text(150).min(1),
          quadrant: text(80),
          ring: text(20),
          description: text(5000),
          opportunities: text(5000),
          reason: text(5000),
          changes: text(5000),
        }),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<DraftCheck>> => {
    await requireAuthRate(context.userId, "ai:checkRequestDraft");
    const { loadRadarContext, catalog, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const d = data.draft;
    const input = [
      `Type: ${d.kind}`,
      `Technology: ${d.name}`,
      d.quadrant && `Section: ${d.quadrant}`,
      d.ring && `Ring: ${d.ring}`,
      d.description && `Description: ${d.description}`,
      d.opportunities && `Use at the company: ${d.opportunities}`,
      d.reason && `Reason: ${d.reason}`,
      d.changes && `Requested changes: ${d.changes}`,
    ]
      .filter(Boolean)
      .join("\n");
    return runTool<DraftCheck>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "draft_check",
      schema: DRAFT_CHECK_SCHEMA,
      userText: input,
      names: ctx.items.map((i) => i.name),
      instructions:
        "Check a technology change request before a reviewer sees it. " +
        "ready = true only when a reviewer could decide without asking for more. " +
        `missing: the information a reviewer will ask for, using these labels where they fit: ${MISSING_INFO_OPTIONS.join("; ")} (other short labels are allowed). ` +
        "tips: up to 3 short, concrete suggestions to improve the request. " +
        "similar: names of existing radar technologies that overlap with or duplicate this one (empty when none). " +
        `Current radar:\n${catalog(ctx)}`,
      input,
    });
  });

// ---------- 4 + 5. One technology: missing guidance drafts, or a review note ----------
export const aiItemAssist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) =>
    z.object({ requestId, itemId: text(200).min(1), mode: z.enum(["gaps", "review"]) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<GapDrafts | ReviewNote>> => {
    await requireAuthRate(context.userId, "ai:aiItemAssist");
    if (!(await canEdit(context))) return deny("Only editors and admins can use this.");
    const { loadRadarContext, catalog, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const item = ctx.items.find((i) => i.id === data.itemId);
    if (!item) return deny("Technology not found.");
    const facts = JSON.stringify(itemFacts(item));
    if (data.mode === "gaps")
      return runTool<GapDrafts>({
        db: context.supabase,
        userId: context.userId,
        requestId: data.requestId,
        schemaName: "item_gaps",
        schema: GAP_SCHEMA,
        instructions:
          "Draft text for the guidance fields of this technology that are empty. For every field that already has text, return an empty string. " +
          "Each draft: 1-3 sentences, practical, written for engineers choosing technology. recommendedAlternative names alternatives (prefer ones on the radar). " +
          `Radar for context:\n${catalog(ctx)}`,
        input: facts,
      });
    return runTool<ReviewNote>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "item_review",
      schema: REVIEW_SCHEMA,
      instructions:
        "Prepare a periodic review note for this technology. recommendation: keep (same ring) or move; ring: the ring you recommend. " +
        "summary: 3-5 sentences on maturity, risk, licence/vendor and fit, based on general knowledge (say it is not a live web search). " +
        "checks: up to 5 concrete things the reviewer should verify before deciding.",
      input: facts,
    });
  });

// ---------- 6. Radar consistency check ----------
export const aiConsistencyCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) => z.object({ requestId }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<{ issues: ConsistencyIssue[] }>> => {
    await requireAuthRate(context.userId, "ai:aiConsistencyCheck");
    if (!(await isAdmin(context))) return deny("Admins only.");
    const { loadRadarContext, catalog, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    return runTool<{ issues: ConsistencyIssue[] }>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "consistency",
      schema: CONSISTENCY_SCHEMA,
      instructions:
        "Find inconsistencies in this radar: likely duplicates, a recommended alternative that is itself on Hold or missing, Hold items used by many teams, " +
        "two competing tools both in Adopt, items in an unexpected quadrant, and overdue reviews. At most 12 issues, most important first. " +
        "items: the technology names involved; suggestion: one concrete fix.",
      input: catalog(ctx, 600),
    });
  });

// ---------- 8. Executive briefing ----------
export const aiExecutiveBriefing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        days: z.union([z.literal(30), z.literal(90), z.literal(365)]),
        quarter: z.enum(["current", "previous"]).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<Briefing>> => {
    await requireAuthRate(context.userId, "ai:aiExecutiveBriefing");
    if (!(await isAdmin(context))) return deny("Admins only.");
    const { loadRadarContext, runTool } = await import("./ai-tools.server");
    const { quarterRange } = await import("./ai-work");
    const ctx = await loadRadarContext(context.supabase);
    const q = data.quarter ? quarterRange(new Date(), data.quarter) : null;
    const since =
      q?.since ?? new Date(Date.now() - data.days * 86_400_000).toISOString().slice(0, 10);
    const until = q?.until ?? "9999-12-31";
    const changes = ctx.items.flatMap((i) =>
      (i.history ?? [])
        .filter((h) => h.date >= since && h.date < until)
        .map(
          (h) => `${h.date}: ${i.name} → ${h.ring}${h.note ? ` (${h.note.slice(0, 120)})` : ""}`,
        ),
    );
    const [{ data: reqs }, decisions] = await Promise.all([
      context.supabase
        .from("technology_requests")
        .select("kind,status,created_at,decided_at")
        .gte("created_at", since)
        .lt("created_at", until),
      typedRpc(context.supabase, "gov_public_decisions", {}).then(
        (r) => (Array.isArray(r.data) ? r.data : []),
        () => [],
      ),
    ]);
    const rings = { adopt: 0, trial: 0, assess: 0, hold: 0 } as Record<string, number>;
    for (const i of ctx.items) rings[i.ring] = (rings[i.ring] ?? 0) + 1;
    const facts = {
      period: q
        ? `${q.label} (${since} to before ${until})`
        : `last ${data.days} days (since ${since})`,
      totals: { technologies: ctx.items.length, byRing: rings },
      ringChanges: changes.slice(0, 80),
      requests: (reqs ?? []).map((r) => `${r.kind}/${r.status}`),
      committeeDecisions: (
        decisions as { decided_at?: string; title?: string; outcome?: string; decision?: string }[]
      )
        .filter((d) => (d.decided_at ?? "") >= since && (d.decided_at ?? "") < until)
        .slice(0, 30)
        .map((d) => `${d.title}: ${d.outcome} — ${String(d.decision ?? "").slice(0, 160)}`),
    };
    return runTool<Briefing>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "briefing",
      schema: BRIEFING_SCHEMA,
      instructions:
        "Write an executive briefing on the Technology Radar for senior management, using only the facts given. " +
        "headline: one sentence. highlights: 3-5 bullets. changes: notable ring changes. decisions: committee decisions. " +
        "risks: items that need leadership attention. next: 2-4 recommended next steps. Short bullets, no jargon.",
      input: JSON.stringify(facts),
    });
  });

// ---------- 9. Natural-language search ----------
export const aiSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_assistant")])
  .validator((d: unknown) => z.object({ requestId, q: text(300).min(3) }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<AiSearchResult>> => {
    await requireAuthRate(context.userId, "ai:aiSearch");
    const { loadRadarContext, catalog, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const res = await runTool<AiSearchResult>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "radar_search",
      schema: SEARCH_SCHEMA,
      userText: data.q,
      names: ctx.items.map((i) => i.name),
      instructions:
        "Answer a search over this radar. matches: up to 8 technologies from the list that best fit the question, best first, with a one-line reason; use exact names from the list only. " +
        `answer: one or two sentences. Radar:\n${catalog(ctx)}`,
      input: data.q,
    });
    if (!res.ok) return res;
    const known = new Set(ctx.items.map((i) => i.name.toLowerCase()));
    return {
      ok: true,
      value: {
        ...res.value,
        matches: res.value.matches.filter((m) => known.has(m.name.toLowerCase())).slice(0, 8),
      },
    };
  });

// ---------- 10. What changed in the technologies I follow ----------
export const aiFollowDigest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) =>
    z.object({ requestId, ids: z.array(text(200).min(1)).min(1).max(100) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<FollowDigest>> => {
    await requireAuthRate(context.userId, "ai:aiFollowDigest");
    const { loadRadarContext, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const ids = new Set(data.ids);
    const followed = ctx.items.filter((i) => ids.has(i.id));
    if (!followed.length) return deny("None of the technologies you follow are on the radar.");
    const today = riyadhToday();
    const facts = followed.map((i) => ({
      name: i.name,
      ring: i.ring,
      status: i.status,
      nextReviewDate: i.nextReviewDate ?? "",
      recentHistory: (i.history ?? []).slice(-3),
    }));
    return runTool<FollowDigest>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "follow_digest",
      schema: DIGEST_SCHEMA,
      instructions:
        `Today is ${today}. Summarise what recently changed for the technologies this person follows and what is coming up (reviews due soon). ` +
        "summary: 1-2 sentences. items: only technologies with something worth noting, with a one-sentence note. Use only the facts given.",
      input: JSON.stringify(facts),
    });
  });

// ---------- 11. Spreadsheet column mapping ----------
export const aiMapImportColumns = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        headers: z.array(text(120)).min(1).max(60),
        sample: z.array(z.array(text(200)).max(60)).max(5),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<ColumnMapping>> => {
    await requireAuthRate(context.userId, "ai:aiMapImportColumns");
    if (!(await canEdit(context))) return deny("Only editors and admins can import.");
    const { runTool } = await import("./ai-tools.server");
    return runTool<ColumnMapping>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "column_mapping",
      schema: MAPPING_SCHEMA,
      instructions:
        "Map each spreadsheet column to a Technology Radar field, or 'ignore'. Use each field at most once (except ignore). " +
        "Return one entry per column, with the column header exactly as given.",
      input: JSON.stringify({ headers: data.headers, sampleRows: data.sample }),
    });
  });

// ---------- 12. Archy: prepare one change from a chat message ----------
/** What this person may do to the technology, from the same policy the technology page uses. */
export interface ChatAccess {
  /** null when the per-technology policy is installed; otherwise the global editor right. */
  legacyEditor: boolean | null;
  capability: { metadata: boolean; cybersecurity: boolean; move: boolean; delete: boolean } | null;
  createQuadrants: string[];
  /** Latest review date allowed for this technology (six months after its last review). */
  reviewLimit: string | null;
}
export type ProposalResult = ChangeProposal & {
  itemId: string | null;
  canEdit: boolean;
  access: ChatAccess;
};

async function chatAccess(ctx: Ctx, itemId: string | null): Promise<ChatAccess> {
  const { data, error } = await ctx.supabase.rpc("technology_policy_status");
  if (error) {
    // Policy not installed: fall back to the global editor right (the database still decides).
    if (error.code === "PGRST202" || error.code === "42883")
      return {
        legacyEditor: await canEdit(ctx),
        capability: null,
        createQuadrants: [],
        reviewLimit: null,
      };
    return {
      legacyEditor: null,
      capability: { metadata: false, cybersecurity: false, move: false, delete: false },
      createQuadrants: [],
      reviewLimit: null,
    };
  }
  const p = (data ?? {}) as {
    items?: {
      itemId: string;
      metadata: boolean;
      cybersecurity: boolean;
      move: boolean;
      delete: boolean;
      reviewLimit?: string | null;
    }[];
    createQuadrants?: string[];
  };
  const c = itemId ? p.items?.find((i) => i.itemId === itemId) : undefined;
  return {
    legacyEditor: null,
    capability: c
      ? {
          metadata: !!c.metadata,
          cybersecurity: !!c.cybersecurity,
          move: !!c.move,
          delete: !!c.delete,
        }
      : null,
    createQuadrants: Array.isArray(p.createQuadrants) ? p.createQuadrants : [],
    reviewLimit: c?.reviewLimit ?? null,
  };
}

export const proposeRadarChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_radar_changes")])
  .validator((d: unknown) => z.object({ requestId, text: text(2000).min(3) }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<ProposalResult>> => {
    await requireAuthRate(context.userId, "ai:proposeRadarChange");
    const { loadRadarContext, catalog, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const today = riyadhToday();
    const res = await runTool<ChangeProposal>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "change_proposal",
      schema: PROPOSAL_SCHEMA,
      userText: data.text,
      names: ctx.items.map((i) => i.name),
      instructions:
        "Turn the person's message into ONE proposed change to the radar. action: add (new technology), move (change ring), edit (change information about an existing technology), remove, or none when the message is not a change. " +
        "name: for move/edit/remove the exact existing name from the list; for add the new technology's name. " +
        `quadrant: one of these ids (${ctx.categories.map((c) => `${c.id} = ${c.name}`).join(", ")}), or "" when not needed. ring: the target ring for add/move, else "". ` +
        "For add, draft description (2-3 sentences) and rationale (why this ring). " +
        "For edit, fill ONLY the fields the person asked to change, with the exact new value they gave, and leave every other field empty: " +
        "description, rationale, whenToUse, whenNotToUse, recommendedAlternative (text); techChampion (owner team or person); teamsUsing (comma-separated teams); " +
        "license (exactly Commercial or Opensource); securityStatus (exactly Approved, Pending review or Not approved); " +
        `nextReviewDate (YYYY-MM-DD; today is ${today}; turn "in 3 months" into a date); documentationUrl and adrUrl (full https links); addTags and removeTags (tag words). ` +
        "Never invent a value the person did not give; when a value is missing, use action none and ask for it in reply. " +
        "reply: one or two sentences telling the person what you prepared; nothing is saved until they confirm. " +
        `Radar:\n${catalog(ctx)}`,
      input: data.text,
    });
    if (!res.ok) return res;
    const { normaliseChoice } = await import("./chat-edit");
    const p = {
      ...res.value,
      license: normaliseChoice("license", res.value.license ?? ""),
      securityStatus: normaliseChoice("securityStatus", res.value.securityStatus ?? ""),
      addTags: res.value.addTags ?? [],
      removeTags: res.value.removeTags ?? [],
    };
    const existing = ctx.items.find((i) => i.name.toLowerCase() === p.name.trim().toLowerCase());
    const validQuadrant = ctx.categories.some((c) => c.id === p.quadrant);
    const none = (reply: string, itemId: string | null): ToolResult<ProposalResult> => ({
      ok: true,
      value: {
        ...p,
        action: "none",
        reply,
        itemId,
        canEdit: false,
        access: { legacyEditor: null, capability: null, createQuadrants: [], reviewLimit: null },
      },
    });
    if (p.action === "add" && existing)
      return none(
        `${existing.name} is already on the radar (${existing.ring}). Ask me to move or edit it instead.`,
        existing.id,
      );
    if (p.action !== "add" && p.action !== "none" && !existing)
      return none(`I could not find "${p.name}" on the radar. Check the name and try again.`, null);
    const access = await chatAccess(context, existing?.id ?? null);
    return {
      ok: true,
      value: {
        ...p,
        quadrant: validQuadrant ? p.quadrant : (existing?.quadrant ?? ""),
        itemId: existing?.id ?? null,
        canEdit: await canEdit(context),
        access,
      },
    };
  });

// ---------- Move requests: draft a clear reason (why now, evidence, what changes) ----------
export const aiMoveReason = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_classify")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        itemId: text(200).min(1),
        toRing: z.enum(["adopt", "trial", "assess", "hold"]),
        notes: text(3000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<MoveReasonDraft>> => {
    await requireAuthRate(context.userId, "ai:aiMoveReason");
    const { loadRadarContext, catalog, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const item = ctx.items.find((i) => i.id === data.itemId);
    if (!item) return deny("Technology not found.");
    return runTool<MoveReasonDraft>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "move_reason",
      schema: MOVE_REASON_SCHEMA,
      userText: `Move ${item.name} to ${data.toRing} on the radar. ${data.notes}`,
      names: ctx.items.map((i) => i.name),
      instructions:
        "Help a person write the reason for a technology radar ring move request, for a reviewer who must approve or reject it. " +
        "Write three parts, each 2-4 plain sentences: why = why it should move to the target ring now; evidence = the facts that support it; impact = what changes for teams and systems, risks and how they are handled. " +
        "Use the person's notes and the technology's radar facts. Never invent numbers, results, incidents or names: where a fact is needed but unknown, write a clear placeholder in square brackets, e.g. [pilot results]. " +
        "questions: up to 4 short questions the person should answer to make the case stronger. " +
        `Radar for context:\n${catalog(ctx)}`,
      input: `Technology facts: ${JSON.stringify(itemFacts(item))}\nTarget ring: ${data.toRing}\nPerson's notes: ${data.notes || "(none)"}`,
    });
  });

// ---------- AI Suggest: explain one recommended ring move for the reviewer ----------
export const aiExplainMove = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_analyst")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        itemId: text(200).min(1),
        toRing: z.enum(["adopt", "trial", "assess", "hold"]),
        aiReason: text(1000),
        source: text(300),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<MoveExplanation>> => {
    await requireAuthRate(context.userId, "ai:aiExplainMove");
    if (!(await canEdit(context))) return deny("Only editors and admins can use this.");
    const { loadRadarContext, catalog, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const item = ctx.items.find((i) => i.id === data.itemId);
    if (!item) return deny("Technology not found.");
    return runTool<MoveExplanation>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "move_explain",
      schema: MOVE_EXPLAIN_SCHEMA,
      instructions:
        "An AI monthly review recommended moving this technology to another radar ring. Explain the recommendation for the person who must approve or reject it. " +
        "why: 2-3 sentences on why the move makes sense now. evidence: the concrete facts behind it, saying plainly when it rests on general knowledge only. " +
        "risks: what could go wrong if it is accepted. impact: what changes for teams and systems that use it. " +
        "confidence: low, medium or high, honestly. checks: up to 4 things the reviewer should verify inside the company before deciding. " +
        "Never invent numbers, incidents, dates or links. " +
        `Radar for context:\n${catalog(ctx)}`,
      input: `Technology facts: ${JSON.stringify(itemFacts(item))}\nRecommended ring: ${data.toRing}\nAI reason: ${data.aiReason}\nAI basis: ${data.source}`,
    });
  });
