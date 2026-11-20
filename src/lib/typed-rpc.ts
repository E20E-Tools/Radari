import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

/**
 * Compile-time typed database RPC calls built on the generated schema: a wrong function name,
 * argument name or argument type fails the typecheck. At runtime this is exactly `client.rpc(fn, args)`.
 */
type Fns = Database["public"]["Functions"];
export type RpcName = keyof Fns;
type GeneratedArgs<F extends RpcName> = Fns[F] extends { Args: infer A } ? A : never;

/**
 * Per-function corrections where the generated types mark an argument non-null but the database
 * function accepts SQL NULL on purpose (listed keys become `T | null`; optional stays optional).
 * Keep each entry to the keys the database really treats as nullable.
 */
export interface RpcNullableArgs {
  /** Account-security notices have no associated technology. */
  notify_users: "_item";
  /** Unknown health measurements stay unknown, not zero. */
  ops_health_record: "_latency" | "_code";
  /** Error capture may have no stack or request identifier. */
  ops_error_record: "_stack" | "_request_id";
  /** Null correlation fields mean unknown/anonymous event context. */
  security_event_record: "_request_id" | "_user" | "_ip_hash";
  /** Null range and search filters mean unrestricted within the authorized window. */
  security_summary: "_from" | "_to";
  security_events_search:
    "_from" | "_to" | "_categories" | "_severities" | "_user" | "_resource" | "_q" | "_event_id";
  /** Non-weakening changes do not require an independent review identifier. */
  security_settings_update: "_review";
  /** Dismissal explanation is optional. */
  unmet_search_dismiss: "_reason";
  /** Optional assessment schedule; null means unscheduled. */
  assessment_upsert: "_next_review_date";
  /** Null role = all roles. */
  admin_list_users: "_role";
  /** `_id` null = create; due date, linked item and owner member are optional. */
  committee_action_upsert: "_id" | "_due" | "_item" | "_owner_member";
  /** Free-text entries have no source reference; linked sources have no entry text. */
  committee_agenda_add: "_ref" | "_entry";
  /** Null skips the optimistic revision check (item created by the decision). */
  committee_apply_decision: "_expected_revision";
  /** Null clears the attendance mark. */
  committee_attendance_mark: "_status";
  /** Proposal, quadrant and ring are optional parts of a proposal. */
  committee_item_propose: "_proposal" | "_quadrant" | "_ring";
  /** Null outcome clears the decision; override reason only when overriding the vote. */
  committee_item_record_decision: "_outcome" | "_override_reason";
  /** `_id` null = create a new member. */
  committee_member_upsert: "_id";
  /** Null user unlinks the member; role is optional. */
  committee_member_link: "_user" | "_role";
  /** Null vote withdraws the ballot. */
  committee_vote_cast_self: "_vote";
  committee_vote_set: "_vote";
  /** Search filters: null = no filter. */
  ops_errors_search:
    | "_id"
    | "_q"
    | "_from"
    | "_to"
    | "_environment"
    | "_module"
    | "_categories"
    | "_severities"
    | "_statuses";
  /** Null range ends = default window. */
  ops_errors_summary: "_from" | "_to";
  /** Null model = the configured provider model. */
  ai_begin_attributed: "_model";
  /** Unknown token counts/cost are estimated by the database; no error text on success. */
  ai_finish_observed: "_tokens_in" | "_tokens_out" | "_cost" | "_error";
  /** System and anonymous events have no acting user. */
  audit_record: "_actor";
  /** Null categories/settings leave that part of the radar unchanged. */
  radar_replace_all: "_categories" | "_settings";
  /** Grant writes: null expiry = no expiry (always null when resetting to inherit). */
  perm_set_service_grant: "_expires";
  perm_set_quadrant_grant: "_expires";
  perm_set_technology_grant: "_expires";
  /** `_id` null = create a new group. */
  perm_group_save: "_id";
  /** Null marks every notification of the caller as read. */
  notifications_mark_read: "_ids";
  /** Comment is optional; anonymous feedback has no user. */
  tech_feedback_submit: "_comment" | "_user";
  /** Non-search events carry no query or result count. */
  ingest_radar_event: "_query" | "_results";
}

type WithNullable<A, K> = { [P in keyof A]: P extends K ? A[P] | null : A[P] };
export type RpcArgs<F extends RpcName> = F extends keyof RpcNullableArgs
  ? WithNullable<GeneratedArgs<F>, RpcNullableArgs[F]>
  : GeneratedArgs<F>;
export type RpcReturns<F extends RpcName> = Fns[F] extends { Returns: infer R } ? R : unknown;

/** Arguments are required when the function has required arguments, optional otherwise, absent for none. */
export type RpcArgsParam<F extends RpcName> = [GeneratedArgs<F>] extends [never]
  ? [args?: undefined]
  : Record<string, never> extends RpcArgs<F>
    ? [args?: RpcArgs<F>]
    : [args: RpcArgs<F>];

export type RpcResult<F extends RpcName> = Promise<{
  data: RpcReturns<F> | null;
  error: { message: string; code?: string } | null;
}>;

type UntypedRpc = (
  fn: string,
  args?: object,
) => PromiseLike<{ data: unknown; error: { message: string } | null }>;

/**
 * Minimal structural client: the generated Supabase client, or an injected test double / server
 * client wrapper. The name and arguments are still checked against the generated schema at the
 * `typedRpc` call site, so injected doubles do not loosen the call's types.
 */
export type RpcCapable = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
};

/**
 * JSON boundary for plain data objects sent as a `jsonb` argument (the client serialises them with
 * JSON.stringify, exactly as before). Use only for values built from JSON-safe fields.
 */
export function asJson(value: object): Json {
  return value as Json;
}

export function typedRpc<F extends RpcName>(
  client: SupabaseClient | RpcCapable,
  fn: F,
  ...args: RpcArgsParam<F>
): RpcResult<F> {
  return Promise.resolve(
    (client.rpc as unknown as UntypedRpc).call(client, fn, args[0]),
  ) as RpcResult<F>;
}
