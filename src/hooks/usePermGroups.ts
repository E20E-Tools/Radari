import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface PermGroup {
  id: string;
  name: string;
  is_quadrant_group: boolean;
  grants_cyber_approval: boolean;
}

/** Loads all groups (admin RLS) once per list render. */
export function usePermGroups() {
  const [groups, setGroups] = useState<PermGroup[]>([]);
  useEffect(() => {
    supabase
      .from("perm_groups")
      .select("id,name,is_quadrant_group,grants_cyber_approval")
      .order("name")
      .then(({ data }) => setGroups((data ?? []) as PermGroup[]));
  }, []);
  return groups;
}

/** Membership for the listed users; writes go only through the audited perm_set_user_groups function. */
export function useMemberships(userIds: string[]) {
  const [map, setMap] = useState<Record<string, string[]>>({});
  const key = userIds.join(",");
  useEffect(() => {
    if (!userIds.length) return setMap({});
    supabase
      .from("perm_group_members")
      .select("user_id,group_id")
      .in("user_id", userIds)
      .then(({ data }) => {
        const m: Record<string, string[]> = {};
        for (const r of data ?? []) (m[r.user_id] ??= []).push(r.group_id);
        setMap(m);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [map, setMap] as const;
}
