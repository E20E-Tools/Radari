import { dbError } from "./safe-db-error";
import { typedRpc, type RpcArgs } from "./typed-rpc";
import { featureGuard } from "./features.functions";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AssessmentCriterion, AssessmentStatus, TechAssessment } from "@/lib/assessments";

const scoreSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
  z.object({ score: z.number().int().min(1).max(5), note: z.string().max(1000).optional() }),
);

const upsertSchema = z.object({
  itemId: z.string().min(1).max(120),
  rationale: z.string().min(3).max(4000),
  evidenceLinks: z.array(z.string().url().startsWith("https://").max(500)).max(20),
  nextReviewDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  scores: scoreSchema,
  assessmentId: z.string().uuid().nullable(),
});

const criteriaSchema = z.array(
  z.object({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
    nameEn: z.string().min(2).max(120),
    nameAr: z.string().max(120).optional(),
    weight: z.number().int().min(0).max(100),
    sort: z.number().int().min(0).max(1000),
    active: z.boolean(),
  }),
);

interface CriterionRow {
  key: string;
  name_en: string;
  name_ar: string;
  weight: number;
  sort: number;
  active: boolean;
}

interface AssessmentRow {
  id: string;
  item_id: string;
  status: string;
  assessor_id: string;
  rationale: string | null;
  evidence_links: unknown;
  next_review_date: string | null;
  weighted_score: number | string | null;
  created_at: string;
  updated_at: string;
}

interface ScoreRow {
  assessment_id: string;
  criterion_key: string;
  score: number;
  note: string;
}

function mapCriterion(r: CriterionRow): AssessmentCriterion {
  return {
    key: r.key,
    nameEn: r.name_en,
    nameAr: r.name_ar,
    weight: r.weight,
    sort: r.sort,
    active: r.active,
  };
}

function mapAssessment(r: AssessmentRow, scores: ScoreRow[]): TechAssessment {
  return {
    id: r.id,
    itemId: r.item_id,
    status: r.status as AssessmentStatus,
    assessorId: r.assessor_id,
    rationale: r.rationale ?? "",
    evidenceLinks: Array.isArray(r.evidence_links) ? r.evidence_links : [],
    nextReviewDate: r.next_review_date,
    weightedScore: r.weighted_score === null ? null : Number(r.weighted_score),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    scores: scores.map((s) => ({ criterionKey: s.criterion_key, score: s.score, note: s.note })),
  };
}

export const listCriteria = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("assessments")])
  .handler(async ({ context }): Promise<AssessmentCriterion[]> => {
    const { data, error } = await context.supabase
      .from("assessment_criteria")
      .select("key, name_en, name_ar, weight, sort, active")
      .order("sort");
    if (error) throw dbError(error.message);
    return (data ?? []).map(mapCriterion);
  });

export const listAssessments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("assessments")])
  .inputValidator((d: unknown) => z.object({ itemId: z.string().min(1).max(120) }).parse(d))
  .handler(async ({ data, context }): Promise<TechAssessment[]> => {
    const { data: rows, error } = await context.supabase
      .from("tech_assessments")
      .select("*")
      .eq("item_id", data.itemId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw dbError(error.message);
    const ids = (rows ?? []).map((r) => r.id);
    const { data: scores } = ids.length
      ? await context.supabase.from("tech_assessment_scores").select("*").in("assessment_id", ids)
      : { data: [] as ScoreRow[] };
    return (rows ?? []).map((r) =>
      mapAssessment(
        r,
        (scores ?? []).filter((s) => s.assessment_id === r.id),
      ),
    );
  });

export const saveAssessment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("assessments")])
  .inputValidator((d: unknown) => upsertSchema.parse(d))
  .handler(async ({ data, context }) => {
    const scores: Record<string, { score: number; note: string }> = {};
    for (const [k, v] of Object.entries(data.scores))
      scores[k] = { score: v.score, note: v.note ?? "" };
    const args: RpcArgs<"assessment_upsert"> = {
      _item_id: data.itemId,
      _rationale: data.rationale,
      _evidence_links: data.evidenceLinks,
      _next_review_date: data.nextReviewDate,
      _scores: scores,
    };
    if (data.assessmentId) args["_assessment_id"] = data.assessmentId;
    const { data: result, error } = await typedRpc(context.supabase, "assessment_upsert", args);
    if (error) throw dbError(error.message);
    return result as { id: string; weighted_score: number | null };
  });

export const setAssessmentStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("assessments")])
  .inputValidator((d: unknown) =>
    z
      .object({
        assessmentId: z.string().uuid(),
        status: z.enum(["draft", "in_review", "approved"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: result, error } = await typedRpc(context.supabase, "assessment_set_status", {
      _assessment_id: data.assessmentId,
      _status: data.status,
    });
    if (error) throw dbError(error.message);
    return result as { id: string; status: AssessmentStatus };
  });

export const saveCriteria = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("assessments")])
  .inputValidator((d: unknown) => z.object({ criteria: criteriaSchema }).parse(d))
  .handler(async ({ data, context }) => {
    // English-only UI: the legacy stored Arabic name is passed through unchanged; a new
    // criterion repeats the English name because the column is required.
    const { data: current } = await context.supabase
      .from("assessment_criteria")
      .select("key, name_ar");
    const storedAr = new Map((current ?? []).map((r) => [r.key, r.name_ar]));
    const payload = data.criteria.map((c) => ({
      key: c.key,
      name_en: c.nameEn,
      name_ar: storedAr.get(c.key) || c.nameEn,
      weight: c.weight,
      sort: c.sort,
      active: c.active,
    }));
    const { data: result, error } = await typedRpc(context.supabase, "assessment_criteria_save", {
      _criteria: payload,
    });
    if (error) throw dbError(error.message);
    return result as { count: number; total_weight: number };
  });

/** Latest approved assessment per item, for comparison. Signed-in only; RLS applies. */
export const listApprovedForCompare = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("assessments")])
  .inputValidator((d: unknown) =>
    z.object({ itemIds: z.array(z.string().min(1).max(120)).min(1).max(4) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("tech_assessments")
      .select("id,item_id,weighted_score,next_review_date,updated_at")
      .in("item_id", data.itemIds)
      .eq("status", "approved")
      .order("updated_at", { ascending: false });
    if (error) throw dbError(error.message);
    const latest = new Map<string, (typeof rows)[number]>();
    for (const r of rows ?? []) if (!latest.has(r.item_id)) latest.set(r.item_id, r);
    const ids = [...latest.values()].map((r) => r.id);
    const { data: scores, error: e2 } = ids.length
      ? await context.supabase
          .from("tech_assessment_scores")
          .select("assessment_id,criterion_key,score")
          .in("assessment_id", ids)
      : {
          data: [] as { assessment_id: string; criterion_key: string; score: number }[],
          error: null,
        };
    if (e2) throw new Error(e2.message);
    return [...latest.values()].map((r) => ({
      itemId: r.item_id,
      weightedScore: r.weighted_score === null ? null : Number(r.weighted_score),
      reviewedAt: r.updated_at,
      nextReviewDate: r.next_review_date,
      scores: Object.fromEntries(
        (scores ?? [])
          .filter((s) => s.assessment_id === r.id)
          .map((s) => [s.criterion_key, s.score]),
      ) as Record<string, number>,
    }));
  });
