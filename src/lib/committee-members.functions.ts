import { requireAuthRate } from "./auth-rate.server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { assertActiveAdmin } from "./admin-guard";
import { safeDbMessage } from "./safe-db-error";
import { CAN_EDIT_ITEMS_RPC, committeeErrorText } from "./committee";
import type { CommitteeRules } from "./committee-rules";
import {
  rpc,
  call,
  requireCommittee,
  base,
  uuid,
  nullableUuid,
  ok,
  loadRules,
} from "./committee-shared.server";

export const getCommitteeAccess = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    const allowed = Boolean((await rpc(context, "committee_access")).data);
    const canEdit = await call<typeof CAN_EDIT_ITEMS_RPC.fn, boolean>(
      context,
      CAN_EDIT_ITEMS_RPC.fn,
      CAN_EDIT_ITEMS_RPC.args(context.userId),
    );
    return { allowed, canEdit: Boolean(canEdit) };
  });

/** Email is optional (blank = none); otherwise a valid address. */
const memberEmail = z.union([z.literal(""), z.string().trim().email().max(254)]);

const memberRole = z.enum(["chair", "member", "observer", "secretary"]);

/** Committee rules and readiness (quorum, majority rule, voting members). */
export const getCommitteeRules = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }): Promise<CommitteeRules> => {
    await requireCommittee(context);
    return loadRules(context);
  });

export const saveCommitteeRules = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        cadence: z.enum(["quarterly", "semiannual"]),
        quorumMode: z.enum(["auto", "fixed"]),
        quorum: z.number().int().min(0).max(50),
        majorityRule: z.enum(["simple", "two_thirds", "unanimous"]),
      })
      .refine((v) => v.quorumMode === "auto" || v.quorum >= 1, { message: "invalid_quorum" })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:saveCommitteeRules");
    await call(context, "committee_rules_save", {
      _cadence: data.cadence,
      _quorum_mode: data.quorumMode,
      _quorum: data.quorumMode === "fixed" ? data.quorum : 0,
      _majority_rule: data.majorityRule,
    });
    return loadRules(context);
  });

/** Set-up wizard: adds the chair, members and secretary one by one (each audited in the DB). */
export const setupCommittee = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        members: z
          .array(
            z.object({
              fullName: z.string().trim().min(1).max(120),
              jobTitle: z.string().trim().max(120),
              email: memberEmail,
              role: memberRole,
            }),
          )
          .min(1)
          .max(30),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:setupCommittee");
    let added = 0;
    for (const m of data.members) {
      const { error } = await rpc(context, "committee_member_upsert", {
        _id: null,
        _full_name: m.fullName,
        _job_title: m.jobTitle,
        _email: m.email,
        _active: true,
        _role: m.role,
      });
      if (error) {
        // Members saved before the failure stay saved; the wizard reloads and shows them.
        throw new Error(committeeErrorText(safeDbMessage(error.message, "committee")));
      }
      added++;
    }
    return { ok: true as const, added };
  });

/** Admin only: removes sample members (deactivates those already used in decisions or minutes). */
export const removeSampleMembers = createServerFn({ method: "POST" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await requireAuthRate(context.userId, "committee:removeSampleMembers");
    await assertActiveAdmin(context, "committee_sample_members");
    const r = await call<
      "committee_sample_members_remove",
      { deleted: number; deactivated: number }
    >(context, "committee_sample_members_remove");
    return { deleted: Number(r?.deleted ?? 0), deactivated: Number(r?.deactivated ?? 0) };
  });

export const upsertCommitteeMember = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: nullableUuid,
        fullName: z.string().trim().min(1).max(120),
        jobTitle: z.string().trim().max(120),
        email: memberEmail,
        active: z.boolean(),
        role: memberRole,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:upsertCommitteeMember");
    return call<"committee_member_upsert", string>(context, "committee_member_upsert", {
      _id: data.id,
      _full_name: data.fullName,
      _job_title: data.jobTitle,
      _email: data.email,
      _active: data.active,
      _role: data.role,
    });
  });

export const updateCommitteeSettings = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) =>
    z
      .object({
        cadence: z.enum(["quarterly", "semiannual"]),
        quorum: z.number().int().min(0).max(50),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:updateCommitteeSettings");
    await call(context, "committee_settings_update", {
      _cadence: data.cadence,
      _quorum: data.quorum,
    });
    return ok;
  });

// ---- Sessions

/** Admin-only: list and grant/revoke the committee manager capability (audited in the DB). */
export const listCommitteeManagers = createServerFn({ method: "GET" })
  .middleware([...base])
  .handler(async ({ context }) => {
    await requireAuthRate(context.userId, "committee:listCommitteeManagers");
    await assertActiveAdmin(context, "committee_managers");
    const rows = await call<
      "committee_managers_list",
      { user_id: string; email: string; granted_at: string }[]
    >(context, "committee_managers_list");
    return (rows ?? []).map((r) => ({
      userId: r.user_id,
      email: r.email,
      grantedAt: r.granted_at,
    }));
  });

export const setCommitteeManager = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ userId: uuid, grant: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:setCommitteeManager");
    await assertActiveAdmin(context, "committee_managers");
    await call(context, "committee_manager_set", { _user: data.userId, _grant: data.grant });
    return { ok: true };
  });

/** Admin only: link a committee member to a user account (NULL unlinks). The DB refuses sample members. */
export const linkCommitteeMember = createServerFn({ method: "POST" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ memberId: uuid, userId: nullableUuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:linkCommitteeMember");
    await assertActiveAdmin(context, "committee_member_link");
    await call(context, "committee_member_link", { _member: data.memberId, _user: data.userId });
    return ok;
  });

/** Admin only: active user accounts matching a search, to link a committee member. */
export const searchCommitteeLinkUsers = createServerFn({ method: "GET" })
  .middleware([...base])
  .inputValidator((d: unknown) => z.object({ search: z.string().trim().max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "committee:searchCommitteeLinkUsers");
    await assertActiveAdmin(context, "committee_member_link");
    const rows = await call<
      "admin_list_users",
      { user_id: string; email: string; suspended: boolean }[]
    >(context, "admin_list_users", { _search: data.search, _role: null, _limit: 20, _offset: 0 });
    return (rows ?? [])
      .filter((r) => !r.suspended)
      .map((r) => ({ userId: r.user_id, email: r.email ?? r.user_id }));
  });
