import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { AgendaItem, MeetingDetail } from "./committee";
import {
  fail,
  call,
  requireCommittee,
  base,
  uuid,
  ring,
  ok,
  type Row,
  str,
  strOrNull,
  loadMeetingDetail,
} from "./committee-shared.server";

export interface ItemComment {
  id: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface ItemTechnology {
  name: string;
  ring: string;
  quadrant: string;
  description: string;
  rationale: string;
  license: string;
  securityStatus: string;
  owner: string;
  revision: number;
}

export interface ItemAssessment {
  score: number | null;
  rationale: string;
  status: string;
  updatedAt: string;
}

export interface CommitteeItemPage {
  detail: MeetingDetail;
  item: AgendaItem;
  comments: ItemComment[];
  technology: ItemTechnology | null;
  assessment: ItemAssessment | null;
  request: { kind: string; status: string; reason: string } | null;
}

/** Agenda item page: the meeting, the item, its discussion, the technology and its latest assessment. */
export const getCommitteeItem = createServerFn({ method: "GET" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }): Promise<CommitteeItemPage> => {
    await requireCommittee(context);
    const db = context.supabase;
    const { data: row, error } = await db
      .from("committee_agenda_items")
      .select("meeting_id,item_id,source_kind,source_ref")
      .eq("id", data.id)
      .maybeSingle();
    if (error) fail(error.message);
    if (!row) fail("not_found");
    const r = row as Row;
    const itemId = strOrNull(r["item_id"]);
    const [detail, cm, tech, asmt, req] = await Promise.all([
      loadMeetingDetail(context, str(r["meeting_id"])),
      db
        .from("committee_comments")
        .select("id,author_label,body,created_at")
        .eq("agenda_item_id", data.id)
        .order("created_at"),
      itemId
        ? db.from("radar_items").select("data,revision").eq("id", itemId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      itemId
        ? db
            .from("tech_assessments")
            .select("weighted_score,rationale,status,updated_at")
            .eq("item_id", itemId)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      r["source_kind"] === "request" && r["source_ref"]
        ? db
            .from("technology_requests")
            .select("kind,status,payload")
            .eq("id", str(r["source_ref"]))
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (cm.error) fail(cm.error.message);
    const item = detail.agenda.find((a) => a.id === data.id);
    if (!item) fail("not_found");
    const t = (tech.data as Row | null)?.["data"] as Row | undefined;
    const a = asmt.data as Row | null;
    const q = req.data as Row | null;
    const payload = (q?.["payload"] ?? {}) as Row;
    return {
      detail,
      item: item!,
      comments: ((cm.data ?? []) as Row[]).map((c) => ({
        id: str(c["id"]),
        author: str(c["author_label"]) || "Committee",
        body: str(c["body"]),
        createdAt: str(c["created_at"]),
      })),
      technology: t
        ? {
            name: str(t["name"]),
            ring: str(t["ring"]),
            quadrant: str(t["quadrant"]),
            description: str(t["description"]).slice(0, 2000),
            rationale: str(t["rationale"]).slice(0, 2000),
            license: str(t["license"]),
            securityStatus: str(t["securityStatus"]),
            owner: str(t["techChampion"]),
            revision: Number((tech.data as Row)["revision"] ?? 0),
          }
        : null,
      assessment: a
        ? {
            score: a["weighted_score"] == null ? null : Number(a["weighted_score"]),
            rationale: str(a["rationale"]).slice(0, 2000),
            status: str(a["status"]),
            updatedAt: str(a["updated_at"]),
          }
        : null,
      request: q
        ? {
            kind: str(q["kind"]),
            status: str(q["status"]),
            reason: str(
              payload["rationale"] ?? payload["justification"] ?? payload["description"],
            ).slice(0, 2000),
          }
        : null,
    };
  });

export interface AgendaSources {
  requestsEnabled: boolean;
  aiEnabled: boolean;
  items: { id: string; name: string; ring: string; quadrant: string; revision: number }[];
  requests: { id: string; title: string; kind: string; status: string; itemId: string | null }[];
  ai: {
    id: string;
    kind: string;
    period: string;
    entries: {
      name: string;
      ring?: string;
      suggested?: string;
      current?: string;
      reason?: string;
    }[];
  }[];
}

export const getCommitteeAgendaSources = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) =>
    call<"committee_agenda_sources", AgendaSources>(context, "committee_agenda_sources"),
  );

export const addCommitteeAgendaItem = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        meetingId: uuid,
        kind: z.enum(["radar", "request", "ai", "new"]),
        ref: z.string().max(200).nullable(),
        entry: z.number().int().min(0).max(500).nullable(),
        title: z.string().trim().max(160),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:addCommitteeAgendaItem");
    return call<"committee_agenda_add", string>(context, "committee_agenda_add", {
      _meeting: data.meetingId,
      _kind: data.kind,
      _ref: data.ref,
      _entry: data.entry,
      _title: data.title,
    });
  });

export const removeCommitteeAgendaItem = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:removeCommitteeAgendaItem");
    await call(context, "committee_agenda_remove", { _id: data.id });
    return ok;
  });

export const reorderCommitteeAgenda = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ meetingId: uuid, ids: z.array(uuid).min(1).max(200) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:reorderCommitteeAgenda");
    await call(context, "committee_agenda_reorder", { _meeting: data.meetingId, _ids: data.ids });
    return ok;
  });

export const proposeCommitteeItem = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid,
        proposal: z.enum(["add", "move", "remove", "keep"]).nullable(),
        quadrant: z.string().max(80).nullable(),
        ring: ring.nullable(),
        note: z.string().max(2000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:proposeCommitteeItem");
    await call(context, "committee_item_propose", {
      _id: data.id,
      _proposal: data.proposal,
      _quadrant: data.quadrant,
      _ring: data.ring,
      _note: data.note,
    });
    return ok;
  });

export const setCommitteeItemLinks = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: uuid,
        links: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(120),
              url: z
                .string()
                .trim()
                .max(500)
                .regex(/^https:\/\//),
            }),
          )
          .max(10),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:setCommitteeItemLinks");
    await call(context, "committee_item_links_set", { _id: data.id, _links: data.links });
    return ok;
  });

export const addCommitteeComment = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ itemId: uuid, body: z.string().trim().min(1).max(2000) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:addCommitteeComment");
    return call<"committee_comment_add", string>(context, "committee_comment_add", {
      _item: data.itemId,
      _body: data.body,
    });
  });

// ---- Votes and decisions
