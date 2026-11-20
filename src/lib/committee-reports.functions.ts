import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import {
  decisionsDigest,
  type CommitteeMeeting,
  type MeetingPack,
  type PackItem,
} from "./committee";
import type { KpiInput } from "./committee-kpis";
import type { SummaryInput } from "./committee-summary";
import {
  fail,
  call,
  requireCommittee,
  base,
  uuid,
  type Row,
  str,
  strOrNull,
  mapLinks,
  loadMeetingDetail,
} from "./committee-shared.server";

/** Optional AI draft of the summary paragraph from recorded decisions; nothing is stored. */
export const draftCommitteeSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai"), featureGuard("governance_committee")])
  .inputValidator((d: unknown) =>
    z
      .object({
        meetingId: uuid,
        requestId: z
          .string()
          .min(8)
          .max(80)
          .regex(/^[\w-]+$/),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; text: string } | { ok: false; error: string }> => {
      await requireAuthRate(context.userId, "committee:draftCommitteeSummary");
      await requireCommittee(context);
      const detail = await loadMeetingDetail(context, data.meetingId);
      const digest = decisionsDigest(detail);
      if (!digest) return { ok: false, error: "Record decisions first." };
      const { requireAiAccount } = await import("@/lib/ai-protection.server");
      const blocked = await requireAiAccount(context.supabase, context.userId);
      if (blocked) return blocked;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { runProviderText } = await import("@/lib/ai-run.server");
      const r = await runProviderText({
        supabaseAdmin,
        userId: context.userId,
        requestKey: data.requestId,
        system:
          "You write concise, neutral minutes for an IT governance committee. Write one English paragraph (max 120 words) summarising the decisions below. Do not invent decisions, names or numbers.",
        user: `Meeting: ${detail.meeting.title}\nDecisions:\n${digest}`,
        effort: "low",
      });
      if (!r.ok) return { ok: false, error: r.error };
      return { ok: true, text: r.text.trim().slice(0, 4000) };
    },
  );

const SUMMARY_PAGE = 1000;

const SUMMARY_MAX_PAGES = 20;

/** Reads every row of a small projection page by page (row cap per request), ordered for stable paging. */
async function readAllRows<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < SUMMARY_MAX_PAGES; i++) {
    const { data, error } = await page(i * SUMMARY_PAGE, (i + 1) * SUMMARY_PAGE - 1);
    if (error) fail(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < SUMMARY_PAGE) break;
  }
  return rows;
}

/**
 * Period summary source rows: statuses and dates only (no names, notes or people).
 * Reads run as the caller, so RLS decides which requests count.
 */
export const getCommitteeSummary = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<SummaryInput> => {
    await requireCommittee(context);
    const db = context.supabase;
    const [requests, decisions, agenda] = await Promise.all([
      readAllRows((a, b) =>
        db.from("technology_requests").select("id,status,created_at").order("id").range(a, b),
      ),
      readAllRows((a, b) =>
        db.from("request_decisions").select("id,action,created_at").order("id").range(a, b),
      ),
      readAllRows((a, b) =>
        db
          .from("committee_agenda_items")
          .select("id,decision,decided_at,applied_at")
          .order("id")
          .range(a, b),
      ),
    ]);
    return {
      requests: requests.map((r) => ({
        status: String(r.status),
        createdAt: String(r.created_at),
      })),
      decisions: decisions.map((r) => ({
        action: String(r.action),
        createdAt: String(r.created_at),
      })),
      agenda: agenda.map((r) => ({
        decision: r.decision ?? null,
        decidedAt: r.decided_at ?? null,
        appliedAt: r.applied_at ?? null,
      })),
    };
  });

// ---- Batch G part 2: conflicts of interest, linked accounts, self e-voting, circulation, public decision

/** Saves the English minutes draft while the session is open (managers; locked once finalized). */
export const saveCommitteeMinutes = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({ meetingId: uuid, en: z.string().max(20000) })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:saveCommitteeMinutes");
    // English-only: the database function still takes an Arabic body, so the legacy stored value is
    // passed back unchanged (never shown or edited, never blanked).
    const { data: stored } = await context.supabase
      .from("committee_minutes")
      .select("body_ar")
      .eq("meeting_id", data.meetingId)
      .maybeSingle();
    const at = await call<"committee_minutes_save", string>(context, "committee_minutes_save", {
      _meeting: data.meetingId,
      _en: data.en,
      _ar: stored?.body_ar ?? "",
    });
    return { updatedAt: String(at) };
  });

const PACK_FILES_MAX = 20;

const PACK_LINK_SECONDS = 15 * 60;

const httpUrl = (u: string) => /^https?:\/\//i.test(u);

const numOrNull = (v: unknown) =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

/**
 * Pre-read pack for managers and linked members (the DB authorizes and shapes it: no votes, attendance or
 * people). Request attachments become short-lived signed download links only after that check passed.
 */
export const getCommitteePack = createServerFn({ method: "GET" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }): Promise<MeetingPack> => {
    const r = await call<"committee_meeting_pack", Row>(context, "committee_meeting_pack", {
      _meeting: data.id,
    });
    const m = (r["meeting"] ?? {}) as Row;
    const items = (Array.isArray(r["items"]) ? r["items"] : []) as Row[];
    const requestIds = [
      ...new Set(items.map((i) => str(i["requestId"])).filter((id) => uuid.safeParse(id).success)),
    ];
    const files = new Map<string, { name: string; url: string }[]>();
    if (requestIds.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const bucket = supabaseAdmin.storage.from("request-attachments");
      await Promise.all(
        requestIds.map(async (rid) => {
          const { data: list } = await bucket.list(rid, { limit: PACK_FILES_MAX });
          const out: { name: string; url: string }[] = [];
          for (const f of list ?? []) {
            if (!f.name || f.name.startsWith(".")) continue;
            const name = f.name.replace(/^[0-9a-f-]{36}-/, "");
            // Always a download, so files never render on our origin.
            const { data: signed } = await bucket.createSignedUrl(
              `${rid}/${f.name}`,
              PACK_LINK_SECONDS,
              {
                download: name,
              },
            );
            if (signed?.signedUrl) out.push({ name, url: signed.signedUrl });
          }
          files.set(rid, out);
        }),
      );
    }
    const outcome = (v: unknown) =>
      ["approved", "rejected", "deferred", "changes_requested"].includes(str(v))
        ? (str(v) as PackItem["previous"][number]["outcome"])
        : null;
    return {
      meeting: {
        id: str(m["id"]),
        title: str(m["title"]),
        meetsAt: str(m["meetsAt"]),
        location: str(m["location"]),
        periodLabel: str(m["periodLabel"]),
        status: (str(m["status"]) || "draft") as CommitteeMeeting["status"],
      },
      manager: r["manager"] === true,
      minutesPerItem: Math.min(120, Math.max(1, numOrNull(r["minutesPerItem"]) ?? 10)),
      items: items.map((i): PackItem => {
        const a = (i["assessment"] ?? null) as Row | null;
        const prev = (Array.isArray(i["previous"]) ? i["previous"] : []) as Row[];
        return {
          id: str(i["id"]),
          sort: Number(i["sort"]) || 0,
          title: str(i["title"]),
          sourceKind: (str(i["sourceKind"]) || "radar") as PackItem["sourceKind"],
          itemId: strOrNull(i["itemId"]),
          proposal: (i["proposal"] ?? null) as PackItem["proposal"],
          proposalQuadrant: strOrNull(i["proposalQuadrant"]),
          proposalRing: strOrNull(i["proposalRing"]),
          proposalNote: str(i["proposalNote"]),
          currentRing: strOrNull(i["currentRing"]),
          currentQuadrant: strOrNull(i["currentQuadrant"]),
          assessment: a
            ? {
                score: numOrNull(a["score"]),
                summary: str(a["summary"]),
                updatedAt: strOrNull(a["updatedAt"]),
              }
            : null,
          links: mapLinks(i["links"]).filter((l) => httpUrl(l.url)),
          files: files.get(str(i["requestId"])) ?? [],
          previous: prev.map((p) => ({
            meetingTitle: str(p["meetingTitle"]),
            decidedOn: str(p["decidedOn"]),
            outcome: outcome(p["outcome"]),
            decision: (p["decision"] ?? null) as PackItem["previous"][number]["decision"],
            fromRing: strOrNull(p["fromRing"]),
            toRing: strOrNull(p["toRing"]),
            rationale: str(p["rationale"]),
          })),
        };
      }),
    };
  });

/** Committee KPI source rows (managers; read as the caller so RLS applies). Computed in committee-kpis.ts. */
export const getCommitteeKpis = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<KpiInput> => {
    await requireCommittee(context);
    const db = context.supabase;
    const [agenda, meetings, attendance, members, actions] = await Promise.all([
      readAllRows((a, b) =>
        db
          .from("committee_agenda_items")
          .select(
            "id,meeting_id,title,item_id,source_kind,source_ref,created_at,decided_at,outcome,decision,applied_at",
          )
          .order("id")
          .range(a, b),
      ),
      readAllRows((a, b) =>
        db.from("committee_meetings").select("id,status,meets_at").order("id").range(a, b),
      ),
      readAllRows((a, b) =>
        db
          .from("committee_attendance")
          .select("meeting_id,member_id,status")
          .order("meeting_id")
          .order("member_id")
          .range(a, b),
      ),
      readAllRows((a, b) =>
        db
          .from("committee_members")
          .select("id,full_name,is_sample,active")
          .order("id")
          .range(a, b),
      ),
      readAllRows((a, b) =>
        db.from("committee_actions").select("id,status,due_date").order("id").range(a, b),
      ),
    ]);
    return {
      agenda: (agenda as Row[]).map((r) => ({
        id: str(r["id"]),
        meetingId: str(r["meeting_id"]),
        title: str(r["title"]),
        itemId: strOrNull(r["item_id"]),
        sourceKind: str(r["source_kind"]),
        sourceRef: strOrNull(r["source_ref"]),
        createdAt: str(r["created_at"]),
        decidedAt: strOrNull(r["decided_at"]),
        outcome: (r["outcome"] ?? null) as KpiInput["agenda"][number]["outcome"],
        decision: (r["decision"] ?? null) as KpiInput["agenda"][number]["decision"],
        appliedAt: strOrNull(r["applied_at"]),
      })),
      meetings: (meetings as Row[]).map((r) => ({
        id: str(r["id"]),
        status: str(r["status"]) as KpiInput["meetings"][number]["status"],
        meetsAt: str(r["meets_at"]),
      })),
      attendance: (attendance as Row[]).map((r) => ({
        meetingId: str(r["meeting_id"]),
        memberId: str(r["member_id"]),
        status: str(r["status"]) as KpiInput["attendance"][number]["status"],
      })),
      members: (members as Row[]).map((r) => ({
        id: str(r["id"]),
        fullName: str(r["full_name"]),
        isSample: r["is_sample"] === true,
        active: r["active"] !== false,
      })),
      actions: (actions as Row[]).map((r) => ({
        status: (str(r["status"]) || "open") as KpiInput["actions"][number]["status"],
        dueDate: strOrNull(r["due_date"]),
      })),
    };
  });
