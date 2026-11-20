import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useFeatures } from "@/lib/feature-provider";
import { getGovAccess } from "@/lib/gov.functions";

/**
 * GovCom header link for every signed-in account that can read the committee's decisions:
 * committee members, managers and admins open the workspace; everyone else opens the public
 * decision log. Display only: every page and server call re-checks access.
 */
export function useCommitteeLink(enabled: boolean) {
  const features = useFeatures();
  const check = useServerFn(getGovAccess);
  const on = enabled && features.allowed("governance_committee");
  const q = useQuery({
    queryKey: ["gov-access"],
    queryFn: () => check(),
    enabled: on,
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (!on) return null;
  return {
    to: q.data?.allowed ? "/manage/committee" : "/decisions",
    label: "GovCom",
    title: "Governance committee",
  };
}
