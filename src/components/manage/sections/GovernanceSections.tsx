import { useI18n } from "@/lib/i18n";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Gavel, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { GovernancePage } from "@/components/GovernancePage";
import { FeatureGate } from "@/lib/feature-provider";
import { useAuth } from "@/lib/auth";
import { SettingRow, SettingsCard } from "../settings-ui";
import { GovernancePolicyEditor } from "@/components/GovernancePanel";
import { RequestSlaSettings } from "@/components/requests/RequestSlaSettings";
import { useQuery } from "@tanstack/react-query";
import {
  CommitteeReadinessNotice,
  CommitteeRulesForm,
  CommitteeSetupWizard,
} from "@/components/committee/CommitteeRules";
import { committeeRulesQuery } from "@/components/committee/query";

export function GovernanceSection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <FeatureGate feature="governance_center">
      <AdminMfaRequired>
        <GovernancePage embedded />
      </AdminMfaRequired>
    </FeatureGate>
  );
}

/** Committee rules and first-time set-up; meetings keep their own page at /manage/committee. */
export function CommitteeSection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <FeatureGate feature="governance_committee">
      <CommitteeSettings />
    </FeatureGate>
  );
}

function CommitteeSettings() {
  const { tx } = useI18n();
  const { data: rules } = useQuery(committeeRulesQuery());
  return (
    <div className="space-y-4">
      {rules && rules.voting === 0 && <CommitteeSetupWizard />}
      {rules && rules.voting > 0 && <CommitteeReadinessNotice rules={rules} />}
      <SettingsCard title={tx("Governance committee")}>
        <SettingRow
          label={tx("Committee workspace")}
          hint={tx("Meetings, agendas, decisions and follow-up actions live on their own page.")}
        >
          <Button asChild>
            <Link to="/manage/committee">
              <Landmark className="size-4" aria-hidden="true" /> {tx("Open committee")}{" "}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </SettingRow>
      </SettingsCard>
      <SettingsCard
        id="committee-rules"
        layout="stack"
        title={tx("Committee rules")}
        description={tx("Committee quorum and the majority rule used to decide agenda items.")}
      >
        <CommitteeRulesForm inSettings />
      </SettingsCard>
    </div>
  );
}

/** Admin decisions happen in the Requests hub review view. */
export function RequestsReviewSection() {
  const { tx } = useI18n();
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <FeatureGate feature="requests">
      <SettingsCard title={tx("Requests review")}>
        <SettingRow
          label={tx("Review queue")}
          hint={tx("Approve, reject, ask for information or send requests to the committee.")}
        >
          <Button asChild>
            <Link to="/requests" search={{ item: "", tab: "review" }}>
              <Gavel className="size-4" aria-hidden="true" /> {tx("Open review")}{" "}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </SettingRow>
      </SettingsCard>
      <div className="mt-4">
        <FeatureGate feature="request_sla">
          <RequestSlaSettings />
        </FeatureGate>
      </div>
      <div className="mt-4">
        <AdminMfaRequired>
          <GovernancePolicyEditor />
        </AdminMfaRequired>
      </div>
    </FeatureGate>
  );
}
