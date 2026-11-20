import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useFeatures } from "@/lib/feature-provider";
import { getMonitoringAccess } from "@/lib/monitoring.functions";

/** Header link for admins and security viewers. Display only; access is enforced on the server. */
export function useMonitoringLink(enabled: boolean) {
  const features = useFeatures();
  const check = useServerFn(getMonitoringAccess);
  const on = enabled && features.allowed("ops_monitoring");
  const q = useQuery({
    queryKey: ["monitoring-access"],
    queryFn: () => check(),
    enabled: on,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return on && q.data?.allowed ? { to: "/monitoring", label: "Monitoring" } : null;
}
