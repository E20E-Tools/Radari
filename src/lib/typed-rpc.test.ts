import { expect, test } from "bun:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { typedRpc } from "./typed-rpc";

/** Runtime is exactly client.rpc(fn, args); the @ts-expect-error lines prove typecheck rejects mistakes. */
test("typedRpc forwards name and arguments unchanged", async () => {
  const seen: unknown[] = [];
  const client = {
    rpc(this: unknown, fn: string, args?: object) {
      seen.push(this === client, fn, args);
      return Promise.resolve({ data: true, error: null });
    },
  } as unknown as SupabaseClient;
  const r = await typedRpc(client, "committee_access");
  await typedRpc(client, "committee_vote_set", { _item: "i", _member: "m", _vote: null });
  expect(r.data).toBe(true);
  expect(seen).toEqual([
    true,
    "committee_access",
    undefined,
    true,
    "committee_vote_set",
    { _item: "i", _member: "m", _vote: null },
  ]);
  if (seen.length < 0) {
    // @ts-expect-error assessment arguments cannot omit required item and scores
    await typedRpc(client, "assessment_upsert", { _rationale: "only" });
    // @ts-expect-error unknown function name
    await typedRpc(client, "committee_no_such_function");
    // @ts-expect-error wrong argument name
    await typedRpc(client, "committee_vote_set", { _itm: "i", _member: "m", _vote: "for" });
    // @ts-expect-error wrong argument type
    await typedRpc(client, "ops_error_set_status", { _id: 1, _status: "new" });
    // @ts-expect-error null not allowed where the database requires a value
    await typedRpc(client, "committee_vote_set", { _item: null, _member: "m", _vote: "for" });
  }
});
