import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { listStaff } from "@/lib/staff.functions";
import { permRead } from "./perm-api";

export interface GroupRow {
  id: string;
  name: string;
  description: string | null;
  quadrant_id: string | null;
  auto_created: boolean;
  /** Members count as Cybersecurity approvers (one such group; it cannot be deleted). */
  grants_cyber_approval: boolean;
}

export function usePermGroupList() {
  return useQuery({
    queryKey: ["perm", "groups"],
    queryFn: () =>
      permRead<GroupRow>(
        "perm_groups",
        "id,name,description,quadrant_id,auto_created,grants_cyber_approval",
        (q: never) => (q as { order: (c: string) => unknown }).order("name"),
      ),
  });
}

export function useStaffList() {
  const list = useServerFn(listStaff);
  return useQuery({
    queryKey: ["perm", "staff"],
    queryFn: () => list({ data: { pageSize: 100 } }),
  });
}
