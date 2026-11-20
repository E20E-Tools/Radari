import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { assertActiveAdmin } from "./admin-guard";
import type { HoldReportRow } from "./hold-report";
import { teamErrorText, USAGE_STATUSES, type UsageStatus } from "./teams";

// R22 team usage (installed). Generated RPC types mark every argument as
// non-null; the database treats null id = create, null status = remove.
const asNullable = <T>(v: T | null | undefined) => (v ?? null) as unknown as T;

export interface ItemTeam {
  teamId: string;
  teamName: string;
  status: UsageStatus;
  since: string;
}
export interface Team {
  id: string;
  name: string;
  ownerUserId: string | null;
  usageCount: number;
}
export interface TeamSuggestion {
  itemId: string;
  legacyName: string;
  teamId: string;
  teamName: string;
}

const itemId = z.string().min(1).max(80);
const fail = (msg: string | undefined): never => {
  throw new Error(teamErrorText(msg));
};

/** Signed-in users see which teams use a technology. */
export const listItemTeams = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("team_usage")])
  .inputValidator((d: unknown) => z.object({ itemId }).parse(d))
  .handler(async ({ data, context }): Promise<ItemTeam[]> => {
    const { data: rows, error } = await context.supabase
      .from("team_usage")
      .select("team_id,status,since,teams(name)")
      .eq("item_id", data.itemId)
      .order("since", { ascending: true });
    if (error) fail(error.message);
    return (
      (rows ?? []) as unknown as {
        team_id: string;
        status: UsageStatus;
        since: string;
        teams: { name: string } | null;
      }[]
    ).map((r) => ({
      teamId: r.team_id,
      teamName: r.teams?.name ?? "Team",
      status: r.status,
      since: r.since,
    }));
  });

/** Admin list of teams with their usage counts. */
export const listTeams = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("team_usage")])
  .handler(async ({ context }): Promise<Team[]> => {
    await assertActiveAdmin(context, "team_usage");
    // Owner ids are admin-only (R11): read them through the admin-gated database action.
    const [{ data: rows, error }, { data: owners, error: ownerError }] = await Promise.all([
      context.supabase.from("teams").select("id,name,team_usage(count)").order("name"),
      context.supabase.rpc("team_owners_admin"),
    ]);
    if (error) fail(error.message);
    if (ownerError) fail(ownerError.message);
    const ownerOf = new Map((owners ?? []).map((o) => [o.team_id, o.owner_user_id]));
    return (
      (rows ?? []) as unknown as {
        id: string;
        name: string;
        team_usage: { count: number }[] | null;
      }[]
    ).map((r) => ({
      id: r.id,
      name: r.name,
      ownerUserId: ownerOf.get(r.id) ?? null,
      usageCount: r.team_usage?.[0]?.count ?? 0,
    }));
  });

export const saveTeam = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("team_usage")])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid().nullish(),
        name: z.string().trim().min(2).max(80),
        ownerUserId: z.string().uuid().nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc("team_upsert", {
      _id: asNullable<string>(data.id),
      _name: data.name,
      _owner: asNullable<string>(data.ownerUserId),
    });
    if (error) fail(error.message);
    return { id: id as unknown as string };
  });

/** Admins or the team owner set (or clear, with status null) a team's usage. */
export const setTeamUsage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("team_usage")])
  .inputValidator((d: unknown) =>
    z
      .object({
        teamId: z.string().uuid(),
        itemId,
        status: z.enum(USAGE_STATUSES).nullable(),
        note: z.string().max(500).nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("team_usage_set", {
      _team: data.teamId,
      _item: data.itemId,
      _status: asNullable<string>(data.status),
      ...(data.note ? { _note: data.note } : {}),
    });
    if (error) fail(error.message);
    return { ok: true };
  });

/** Admin-only read of legacy free-text matches; confirming uses setTeamUsage. */
export const listTeamSuggestions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("team_usage")])
  .handler(async ({ context }): Promise<TeamSuggestion[]> => {
    await assertActiveAdmin(context, "team_usage");
    const { data: rows, error } = await context.supabase.rpc("team_usage_suggestions");
    if (error) fail(error.message);
    return (
      (rows ?? []) as unknown as {
        item_id: string;
        legacy_name: string;
        team_id: string;
        team_name: string;
      }[]
    ).map((r) => ({
      itemId: r.item_id,
      legacyName: r.legacy_name,
      teamId: r.team_id,
      teamName: r.team_name,
    }));
  });

/** Hold compliance report (role holders; the database enforces it). */
export const getHoldReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("team_usage")])
  .handler(async ({ context }): Promise<HoldReportRow[]> => {
    const { data: rows, error } = await context.supabase.rpc("hold_compliance_report");
    if (error) fail(error.message);
    return (rows ?? []) as unknown as HoldReportRow[];
  });
