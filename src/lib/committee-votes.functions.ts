import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ActionItem, AgendaItem, VoteCastBy, CommitteeMeeting, MemberRole } from "./committee";
import { call, base, uuid, ok, type Row, str, strOrNull } from "./committee-shared.server";

export const setCommitteeVote = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        itemId: uuid,
        memberId: uuid,
        vote: z.enum(["for", "against", "abstain"]).nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:setCommitteeVote");
    await call(context, "committee_vote_set", {
      _item: data.itemId,
      _member: data.memberId,
      _vote: data.vote,
    });
    return ok;
  });

/** Declare a conflict of interest: the member themself (linked), the linked secretary or a manager (DB checks). */
export const declareCommitteeRecusal = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ itemId: uuid, memberId: uuid, reason: z.string().trim().min(3).max(500) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:declareCommitteeRecusal");
    await call(context, "committee_recusal_declare", {
      _item: data.itemId,
      _member: data.memberId,
      _reason: data.reason,
    });
    return ok;
  });

export const withdrawCommitteeRecusal = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ itemId: uuid, memberId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:withdrawCommitteeRecusal");
    await call(context, "committee_recusal_withdraw", {
      _item: data.itemId,
      _member: data.memberId,
    });
    return ok;
  });

/** The signed-in linked member's own vote (held session when present, or an open circulation). */
export const castMyCommitteeVote = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ itemId: uuid, vote: z.enum(["for", "against", "abstain"]).nullable() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:castMyCommitteeVote");
    await call(context, "committee_vote_cast_self", { _item: data.itemId, _vote: data.vote });
    return ok;
  });

export const openCommitteeCirculation = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z.object({ itemId: uuid, days: z.number().int().min(1).max(14) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:openCommitteeCirculation");
    await call(context, "committee_circulation_open", { _item: data.itemId, _days: data.days });
    return ok;
  });

export const cancelCommitteeCirculation = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ itemId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:cancelCommitteeCirculation");
    await call(context, "committee_circulation_cancel", { _item: data.itemId });
    return ok;
  });

export interface BallotItem {
  id: string;
  title: string;
  meetingId: string;
  meetingTitle: string;
  meetsAt: string;
  meetingStatus: CommitteeMeeting["status"];
  proposal: AgendaItem["proposal"];
  proposalRing: string | null;
  proposalQuadrant: string | null;
  proposalNote: string;
  currentRing: string | null;
  mode: "session" | "circulation" | "upcoming";
  deadline: string | null;
  present: boolean;
  myVote: "for" | "against" | "abstain" | null;
  castBy: VoteCastBy | null;
  requester: boolean;
  declared: string | null;
}

export interface MyBallot {
  member: { id: string; fullName: string; role: MemberRole } | null;
  items: BallotItem[];
  actions: {
    id: string;
    description: string;
    dueDate: string | null;
    status: ActionItem["status"];
    meetingTitle: string;
  }[];
}

/** My committee votes: open items for the signed-in linked member only (the DB resolves the link). */
export const getMyCommitteeBallot = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<MyBallot> => {
    const r = await call<"committee_my_ballot", Row | null>(context, "committee_my_ballot");
    const m = (r?.["member"] ?? null) as Row | null;
    const items = (Array.isArray(r?.["items"]) ? r["items"] : []) as Row[];
    const actions = (Array.isArray(r?.["actions"]) ? r["actions"] : []) as Row[];
    const vote = (v: unknown) => (v === "for" || v === "against" || v === "abstain" ? v : null);
    return {
      member: m
        ? { id: str(m["id"]), fullName: str(m["fullName"]), role: str(m["role"]) as MemberRole }
        : null,
      items: items.map((i) => ({
        id: str(i["id"]),
        title: str(i["title"]),
        meetingId: str(i["meetingId"]),
        meetingTitle: str(i["meetingTitle"]),
        meetsAt: str(i["meetsAt"]),
        meetingStatus: str(i["meetingStatus"]) as CommitteeMeeting["status"],
        proposal: (i["proposal"] ?? null) as AgendaItem["proposal"],
        proposalRing: strOrNull(i["proposalRing"]),
        proposalQuadrant: strOrNull(i["proposalQuadrant"]),
        proposalNote: str(i["proposalNote"]),
        currentRing: strOrNull(i["currentRing"]),
        mode:
          i["mode"] === "session"
            ? "session"
            : i["mode"] === "circulation"
              ? "circulation"
              : "upcoming",
        deadline: strOrNull(i["deadline"]),
        present: i["present"] === true,
        myVote: vote(i["myVote"]),
        castBy: i["castBy"] === "self" ? "self" : i["castBy"] === "proxy" ? "proxy" : null,
        requester: i["requester"] === true,
        declared: strOrNull(i["declared"]),
      })),
      actions: actions.map((a) => ({
        id: str(a["id"]),
        description: str(a["description"]),
        dueDate: strOrNull(a["dueDate"]),
        status: (str(a["status"]) || "open") as ActionItem["status"],
        meetingTitle: str(a["meetingTitle"]),
      })),
    };
  });
