import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { requireAuthRate } from "./auth-rate.server";
import { typedRpc } from "./typed-rpc";
import type { ToolResult } from "./ai-tools";
import {
  CYBER_BRIEF_SCHEMA,
  EXIT_PLAN_SCHEMA,
  FIX_FIELDS,
  OWNER_REVIEW_SCHEMA,
  TEXT_FIX_SCHEMA,
  TRIAGE_SCHEMA,
  matchFixes,
  type CheckedFix,
  type CyberBrief,
  type ExitPlanDraft,
  type OwnerReview,
  type RequestTriage,
  type TextFix,
} from "./ai-work";

/**
 * AI helpers for everyday work: security brief, owner review, exit plan, request triage and text
 * clean-up. Same rules as ai-tools.functions.ts: signed in, behind an AI service switch, rate
 * limited, one budgeted call, unstored draft. Extra context is read with the caller's own session,
 * so a reply never draws on anything the caller could not open themselves.
 */

const requestId = z
  .string()
  .min(8)
  .max(80)
  .regex(/^[\w-]+$/);
const itemId = z.string().trim().min(1).max(200);
type Db = import("@supabase/supabase-js").SupabaseClient;
type Ctx = { supabase: Db; userId: string };
const deny = (error: string) => ({ ok: false as const, error });

async function canEdit(ctx: Ctx) {
  const { data } = await typedRpc(ctx.supabase, "can_edit_items", { _user_id: ctx.userId });
  return data === true;
}
/** Admin-only AI tools use the shared guard (live-session check + audited denial). */
async function isAdmin(ctx: Ctx) {
  const { isActiveAdminCaller } = await import("./admin-guard");
  return isActiveAdminCaller(ctx, "ai_admin_tool");
}

type StewardRow = {
  owner_user_id: string | null;
  criticality: string;
  last_reviewed: string | null;
  next_review: string | null;
  plan_kind: string;
  migration_milestone: string;
  sunset_date: string | null;
  relations: unknown;
  dependencies: string[];
};
async function stewardship(db: Db, id: string): Promise<StewardRow | null> {
  const { data } = await db
    .from("technology_stewardship")
    .select(
      "owner_user_id,criticality,last_reviewed,next_review,plan_kind,migration_milestone,sunset_date,relations,dependencies",
    )
    .eq("item_id", id)
    .maybeSingle();
  return (data as StewardRow | null) ?? null;
}
type Relation = { target: string; type: string; note: string };
const relationsOf = (s: StewardRow | null): Relation[] =>
  Array.isArray(s?.relations) ? (s.relations as Relation[]) : [];

/** Editors, or the technology's own owner. */
async function mayWorkOn(ctx: Ctx, s: StewardRow | null) {
  return (s?.owner_user_id != null && s.owner_user_id === ctx.userId) || (await canEdit(ctx));
}

// ---------- 1. Security brief (Cybersecurity approvers) ----------
export const aiCyberBrief = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) =>
    z
      .object({
        requestId,
        target: z.union([z.object({ itemId }), z.object({ techRequestId: z.string().uuid() })]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ToolResult<CyberBrief>> => {
    await requireAuthRate(context.userId, "ai:aiCyberBrief");
    const { data: approver } = await typedRpc(context.supabase, "is_cyber_approver", {
      _uid: context.userId,
    });
    if (approver !== true) return deny("Only Cybersecurity approvers can use this.");
    const { loadRadarContext, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    let facts: Record<string, unknown>;
    if ("itemId" in data.target) {
      const item = ctx.items.find((i) => i.id === (data.target as { itemId: string }).itemId);
      if (!item) return deny("Technology not found.");
      const [s, past] = await Promise.all([
        stewardship(context.supabase, item.id),
        context.supabase
          .from("adopt_security_reviews")
          .select("reviewed_at,outcome,note")
          .eq("item_id", item.id)
          .order("reviewed_at", { ascending: false })
          .limit(5),
      ]);
      facts = {
        purpose: "yearly security re-check of a technology in Adopt",
        technology: itemFacts(item),
        relations: relationsOf(s).map((r) => ({
          type: r.type,
          with: ctx.items.find((i) => i.id === r.target)?.name ?? r.target,
          note: r.note,
        })),
        criticality: s?.criticality ?? "unknown",
        earlierChecks: (past.data ?? []).map((p) => ({
          date: String(p.reviewed_at).slice(0, 10),
          outcome: p.outcome,
          note: String(p.note).slice(0, 400),
        })),
      };
    } else {
      const { data: req } = await context.supabase
        .from("technology_requests")
        .select("kind,item_id,payload,status")
        .eq("id", data.target.techRequestId)
        .maybeSingle();
      if (!req) return deny("Request not found.");
      const p = (req.payload ?? {}) as Record<string, unknown>;
      const pick = (k: string) => String(p[k] ?? "").slice(0, 3000);
      const existing = req.item_id ? ctx.items.find((i) => i.id === req.item_id) : undefined;
      facts = {
        purpose: `request to ${req.kind === "add" ? "add a new technology" : "move a technology"} into Adopt`,
        request: {
          name: pick("name"),
          section: pick("quadrant"),
          ring: pick("ring"),
          description: pick("description"),
          useAtCompany: pick("opportunities"),
          reason: pick("reason"),
          department: pick("department"),
        },
        current: existing ? itemFacts(existing) : null,
      };
    }
    return runTool<CyberBrief>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "cyber_brief",
      schema: CYBER_BRIEF_SCHEMA,
      instructions:
        "Prepare a short security brief for a Cybersecurity approver, using only the facts given plus general knowledge of the product (say so; this is not a live vulnerability search). " +
        "summary: 2-3 sentences. dataHandled / integrations / access: what the facts say about the data it touches, what it connects to, and how people or systems sign in; write 'Not stated' when the facts do not say. " +
        "gaps: information the approver still needs from the requester. checks: up to 6 concrete things to verify (vendor security advisories, supported version, SSO/MFA, data location, logging, licence). " +
        "outcome: looks_clear only when nothing important is missing; need_info when key facts are missing; concern when the facts show a real risk. " +
        "note: a starting note for the approver's record listing what still has to be verified, with [brackets] for anything only the approver can fill in. Never claim that a check was done.",
      input: JSON.stringify(facts),
    });
  });

// ---------- 2. Periodic review for the owner ----------
export const aiOwnerReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) => z.object({ requestId, itemId }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<OwnerReview>> => {
    await requireAuthRate(context.userId, "ai:aiOwnerReview");
    const s = await stewardship(context.supabase, data.itemId);
    if (!(await mayWorkOn(context, s)))
      return deny("Only the technology's owner, editors and admins can use this.");
    const { loadRadarContext, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const item = ctx.items.find((i) => i.id === data.itemId);
    if (!item) return deny("Technology not found.");
    const since = s?.last_reviewed ?? "";
    const [reqs, events] = await Promise.all([
      context.supabase
        .from("technology_requests")
        .select("kind,status,created_at")
        .eq("item_id", item.id)
        .order("created_at", { ascending: false })
        .limit(10),
      context.supabase
        .from("review_events")
        .select("kind,old_date,new_date,reason,created_at")
        .eq("item_id", item.id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);
    const facts = {
      technology: itemFacts(item),
      lastReviewed: since || "never",
      nextReview: s?.next_review ?? item.nextReviewDate ?? "not set",
      criticality: s?.criticality ?? "normal",
      changesSinceLastReview: (item.history ?? []).filter((h) => !since || h.date >= since),
      requests: (reqs.data ?? [])
        .filter((r) => !since || String(r.created_at) >= since)
        .map((r) => `${String(r.created_at).slice(0, 10)} ${r.kind}/${r.status}`),
      reviewDateChanges: (events.data ?? []).map(
        (e) =>
          `${String(e.created_at).slice(0, 10)} ${e.kind}: ${String(e.reason ?? "").slice(0, 160)}`,
      ),
      relations: relationsOf(s).map((r) => ({
        type: r.type,
        with: ctx.items.find((i) => i.id === r.target)?.name ?? r.target,
      })),
    };
    return runTool<OwnerReview>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "owner_review",
      schema: OWNER_REVIEW_SCHEMA,
      instructions:
        "Help the owner of this technology prepare its periodic review. " +
        "summary: 2-4 sentences on where it stands, based on the facts and general knowledge (say it is not a live web search). " +
        "changes: what changed since the last review, from the facts only (empty when nothing changed). " +
        "ringFits: whether the current ring still looks right; ring: the ring you would suggest; ringNote: one sentence why. " +
        "questions: up to 5 questions the owner should answer before confirming the review (teams using it, version, incidents, cost, alternatives).",
      input: JSON.stringify(facts),
    });
  });

// ---------- 3. Exit plan for Hold ----------
export const aiExitPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) => z.object({ requestId, itemId }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<ExitPlanDraft>> => {
    await requireAuthRate(context.userId, "ai:aiExitPlan");
    const s = await stewardship(context.supabase, data.itemId);
    if (!(await mayWorkOn(context, s)))
      return deny("Only the technology's owner, editors and admins can use this.");
    const { loadRadarContext, catalog, itemFacts, runTool } = await import("./ai-tools.server");
    const ctx = await loadRadarContext(context.supabase);
    const item = ctx.items.find((i) => i.id === data.itemId);
    if (!item) return deny("Technology not found.");
    const { data: others } = await context.supabase
      .from("technology_stewardship")
      .select("item_id,relations");
    const usedBy = (others ?? [])
      .filter((o) =>
        (Array.isArray(o.relations) ? (o.relations as Relation[]) : []).some(
          (r) => r.target === item.id,
        ),
      )
      .map((o) => ctx.items.find((i) => i.id === o.item_id)?.name ?? o.item_id);
    const facts = {
      technology: itemFacts(item),
      relations: relationsOf(s).map((r) => ({
        type: r.type,
        with: ctx.items.find((i) => i.id === r.target)?.name ?? r.target,
        note: r.note,
      })),
      linkedFrom: usedBy,
      currentPlan: s
        ? { kind: s.plan_kind, milestone: s.migration_milestone, sunset: s.sunset_date }
        : null,
    };
    return runTool<ExitPlanDraft>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "exit_plan",
      schema: EXIT_PLAN_SCHEMA,
      instructions:
        "Draft an exit plan for moving teams off this technology. " +
        "replacement: the exact name of a technology from the radar list below (prefer Adopt or Trial), or an empty string when none fits. why: one sentence. " +
        "milestone: one line under 300 characters describing the next concrete milestone. sunsetMonths: a realistic number of months (3-36) until retirement. " +
        "phases: 3-4 phases (for example Prepare, Migrate, Retire), each with 2-4 short steps. risks: up to 4. Use only the facts and general knowledge; say what is unknown. " +
        `Radar:\n${catalog(ctx)}`,
      input: JSON.stringify(facts),
    });
  });

// ---------- 4. Request triage (admins) ----------
export const aiTriageRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_classify")])
  .validator((d: unknown) => z.object({ requestId, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<RequestTriage>> => {
    await requireAuthRate(context.userId, "ai:aiTriageRequest");
    if (!(await isAdmin(context))) return deny("Admins only.");
    const { data: req } = await context.supabase
      .from("technology_requests")
      .select("id,kind,item_id,payload,status,created_at")
      .eq("id", data.id)
      .maybeSingle();
    if (!req) return deny("Request not found.");
    const { loadRadarContext, catalog, runTool } = await import("./ai-tools.server");
    const [ctx, open] = await Promise.all([
      loadRadarContext(context.supabase),
      context.supabase
        .from("technology_requests")
        .select("id,kind,payload,status")
        .is("published_at", null)
        .neq("id", req.id)
        .limit(60),
    ]);
    const p = (req.payload ?? {}) as Record<string, unknown>;
    const pick = (k: string) => String(p[k] ?? "").slice(0, 2500);
    const facts = {
      request: {
        type: req.kind,
        name: pick("name"),
        section: pick("quadrant"),
        ring: pick("ring"),
        fromRing: pick("fromRing"),
        description: pick("description"),
        useAtCompany: pick("opportunities"),
        reason: pick("reason"),
        department: pick("department"),
      },
      otherOpenRequests: (open.data ?? [])
        .filter((o) => !["rejected", "withdrawn"].includes(String(o.status)))
        .map((o) => `${o.kind}: ${String((o.payload as { name?: string })?.name ?? "")}`),
    };
    return runTool<RequestTriage>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "request_triage",
      schema: TRIAGE_SCHEMA,
      instructions:
        "Triage this technology request for an admin. priority: high when it blocks a team or touches security, low for small wording edits. " +
        "routes: who should look at it — section_editors (the section's editors), cybersecurity (anything going to Adopt, handling personal or sensitive data, or affecting access), " +
        "committee (new technologies, moves to Adopt or Hold, or high-impact changes), architecture (overlaps or platform-wide impact), admin_only (small edits an admin can decide alone). " +
        "needsCommittee and reason: one sentence. duplicates: names of radar technologies or other open requests that overlap (empty when none). " +
        "missing: information to ask the requester for (empty when none). Use only the facts given. " +
        `Radar:\n${catalog(ctx)}`,
      input: JSON.stringify(facts),
    });
  });

// ---------- 6. Text clean-up (editors) ----------
export const aiTextFixes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_insights")])
  .validator((d: unknown) => z.object({ requestId }).parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<{ fixes: CheckedFix[] }>> => {
    await requireAuthRate(context.userId, "ai:aiTextFixes");
    if (!(await canEdit(context))) return deny("Only editors and admins can use this.");
    const { loadRadarContext, runTool } = await import("./ai-tools.server");
    const [ctx, stew] = await Promise.all([
      loadRadarContext(context.supabase),
      context.supabase.from("technology_stewardship").select("item_id,relations"),
    ]);
    const textFields = FIX_FIELDS.filter((f) => f !== "relationNote");
    const items = ctx.items.map((i) => ({
      id: i.id,
      name: i.name,
      fields: Object.fromEntries(textFields.map((f) => [f, String(i[f] ?? "")])) as Record<
        string,
        string
      >,
    }));
    const relations = (stew.data ?? []).flatMap((s) =>
      (Array.isArray(s.relations) ? (s.relations as Relation[]) : [])
        .filter((r) => typeof r.note === "string")
        .map((r) => ({ itemId: s.item_id as string, targetId: r.target, note: r.note })),
    );
    const name = (id: string) => ctx.items.find((i) => i.id === id)?.name ?? id;
    const input = JSON.stringify({
      technologies: items.slice(0, 300).map((i) => ({
        name: i.name,
        ...Object.fromEntries(Object.entries(i.fields).map(([k, v]) => [k, v.slice(0, 600)])),
        relationNotes: relations
          .filter((r) => r.itemId === i.id && r.note.trim())
          .map((r) => ({ relatedTo: name(r.targetId), note: r.note })),
      })),
    });
    const r = await runTool<{ fixes: TextFix[] }>({
      db: context.supabase,
      userId: context.userId,
      requestId: data.requestId,
      schemaName: "text_fixes",
      schema: TEXT_FIX_SCHEMA,
      instructions:
        "Find weak texts in this radar and suggest a clearer rewrite for each: placeholder or test text (for example random letters), text that is far too short to help, " +
        "obvious typos, or a note that does not say anything. At most 12 fixes, worst first. " +
        "technology: the exact name; field: which text; relatedTo: the related technology's exact name for relationNote, otherwise an empty string; " +
        "current: the current text copied exactly; suggested: the rewrite (relation notes at most 200 characters; never invent facts — when the meaning cannot be known, suggest a neutral wording such as 'Integration to be described by the owner'); reason: a few words. " +
        "Skip texts that are fine. Never invent facts about the organisation.",
      input,
    });
    if (!r.ok) return r;
    return { ok: true, value: { fixes: matchFixes(r.value.fixes ?? [], items, relations) } };
  });
