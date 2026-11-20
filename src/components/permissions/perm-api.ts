import { supabase } from "@/integrations/supabase/client";
import { typedRpc, type RpcArgsParam, type RpcName } from "@/lib/typed-rpc";

type RpcResult = { data: unknown; error: { message: string } | null };
/**
 * Calls the audited perm_* definer functions; the database checks the caller is an active admin.
 * Names and arguments are checked against the generated schema; results stay `unknown` for callers.
 */
export function permRpc<F extends RpcName & `perm_${string}`>(
  name: F,
  ...args: RpcArgsParam<F>
): Promise<RpcResult> {
  return typedRpc(supabase, name, ...args);
}

type FromResult<T> = { data: T[] | null; error: { message: string } | null };
/** Admin-RLS reads of perm_* tables (some are newer than the generated types). */
export async function permRead<T>(
  table: string,
  columns: string,
  apply?: (q: never) => unknown,
): Promise<T[]> {
  const from = supabase.from.bind(supabase) as unknown as (t: string) => {
    select: (c: string) => unknown;
  };
  let q = from(table).select(columns);
  if (apply) q = apply(q as never);
  const { data, error } = (await (q as Promise<FromResult<T>>)) ?? { data: [], error: null };
  if (error) throw new Error(error.message);
  return data ?? [];
}
