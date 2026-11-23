import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/lib/auth";
import { listStaff } from "@/lib/staff.functions";
import { MAX_PAGE_SIZE } from "@/lib/roles";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Admins see account emails instead of raw user ids in logs. Everyone else
 * keeps the id: the lookup is admin-only on the server, so nothing extra leaks.
 */
export function useUserLabel() {
  const { isAdmin } = useAuth();
  const list = useServerFn(listStaff);
  const users = useQuery({
    queryKey: ["user-email-labels"],
    enabled: isAdmin,
    retry: false,
    staleTime: 5 * 60_000,
    queryFn: () => list({ data: { pageSize: MAX_PAGE_SIZE } }),
  });
  const map = new Map((users.data?.users ?? []).map((u) => [u.userId, u.email]));
  return (value: string | null | undefined): string => {
    if (!value) return "—";
    if (!UUID.test(value)) return value;
    return map.get(value) ?? value;
  };
}
