import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "./auth";
import { getTechnologyPolicy } from "./technology-policy.functions";
import { useMyLockedTechnologies } from "./perm-services";

export function useTechnologyPolicy() {
  const { user } = useAuth();
  const fetch = useServerFn(getTechnologyPolicy);
  return useQuery({
    queryKey: ["technology-policy", user?.id ?? "guest"],
    queryFn: () => fetch(),
    enabled: !!user,
    staleTime: 0,
    refetchInterval: 30000,
    retry: false,
  });
}

/** Item capabilities never broaden permissions for unrelated application features. */
export function useTechnologyAccess(itemId?: string) {
  const { canEdit } = useAuth();
  const policy = useTechnologyPolicy();
  const capability = policy.data?.items.find((c) => c.itemId === itemId);
  const legacy = policy.data?.installed === false;
  // Explicit view-only technology grants hide edit controls; the database refuses the write regardless.
  const lockedSet = useMyLockedTechnologies();
  const locked = Boolean(itemId && lockedSet.has(itemId));
  return {
    policy,
    capability,
    locked,
    edit:
      !locked &&
      (legacy ? canEdit : capability?.metadata === true || capability?.cybersecurity === true),
    move: !locked && (legacy ? canEdit : capability?.move === true),
  };
}
