import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useFeatures } from "@/lib/feature-provider";
import { getSecurityAccess } from "@/lib/security-audit.functions";

/** Header link for admins and security viewers. Display only; access is enforced on the server. */
export function useSecurityLink(enabled: boolean) {
  const features = useFeatures();
  const check = useServerFn(getSecurityAccess);
  const on = enabled && features.allowed("security_audit");
  const q = useQuery({
    queryKey: ["security-access"],
    queryFn: () => check(),
    enabled: on,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return on && q.data?.allowed ? { to: "/security", label: "Security" } : null;
}
