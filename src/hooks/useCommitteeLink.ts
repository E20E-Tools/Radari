import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useFeatures } from "@/lib/feature-provider";
import { getCommitteeAccess } from "@/lib/committee-members.functions";

/** Header link for committee managers who are not admins (admins reach it from Settings). Display only. */
export function useCommitteeLink(enabled: boolean) {
  const features = useFeatures();
  const check = useServerFn(getCommitteeAccess);
  const on = enabled && features.allowed("governance_committee");
  const q = useQuery({
    queryKey: ["committee-access"],
    queryFn: () => check(),
    enabled: on,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return on && q.data?.allowed ? { to: "/manage/committee", label: "Governance committee" } : null;
}
