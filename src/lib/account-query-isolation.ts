import type { Query } from "@tanstack/react-query";

/** Query keys whose data is identical for every visitor and may survive an account switch. */
const PUBLIC_QUERY_ROOTS = new Set(["citation"]);

/** True when a cached query may hold account-specific data and must be dropped on switch/sign-out. */
export function isAccountScopedQuery(query: Pick<Query, "queryKey">): boolean {
  const root = query.queryKey[0];
  return !(typeof root === "string" && PUBLIC_QUERY_ROOTS.has(root));
}

/** Decide whether moving from one signed-in identity to another requires clearing caches. */
export function identityChanged(prev: string | null | undefined, next: string | null): boolean {
  // `undefined` = not resolved yet (first load): nothing cached belongs to another account.
  return prev !== undefined && prev !== next;
}
