import { useI18n } from "@/lib/i18n";
import { ReviewCoverCard } from "@/components/requests/ReviewCoverCard";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Gavel, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { GovernancePage } from "@/components/GovernancePage";
import { FeatureGate } from "@/lib/feature-provider";
import { useAuth } from "@/lib/auth";
import { SettingRow, SettingsCard } from "../settings-ui";
import { GovernancePolicyEditor } from "@/components/GovernancePanel";
import { PublicHolidaysSettings } from "@/components/requests/PublicHolidaysSettings";
import { RequestSlaSettings } from "@/components/requests/RequestSlaSettings";
import { GovRulesForm } from "@/components/gov/GovRules";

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
  return (
    <div className="space-y-4">
      <SettingsCard title={tx("Governance committee")}>
        <SettingRow
          label={tx("Committee workspace")}
          hint={tx(
            "Pipeline, meetings, decisions, execution, targets, team and reports live on their own page.",
          )}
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
        description={tx(
          "Quorum, majority rule, deadlines and the requirements every item must meet.",
        )}
      >
        <GovRulesForm />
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
      <SettingsCard title={tx("Requests")}>
        <SettingRow
          label={tx("Decisions and figures")}
          hint={tx(
            "Approve, approve with changes, return, reject or send to the committee on the Requests page.",
          )}
        >
          <Button asChild variant="outline">
            <Link to="/requests" search={{ item: "", tab: "overview" }}>
              <Gavel className="size-4" aria-hidden="true" /> {tx("Open requests")}{" "}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        </SettingRow>
      </SettingsCard>
      <FeatureGate feature="review_cover">
        <div className="mt-4">
          <ReviewCoverCard />
        </div>
      </FeatureGate>
      <div className="mt-4">
        <FeatureGate feature="request_sla">
          <RequestSlaSettings />
          <div className="mt-4">
            <PublicHolidaysSettings />
          </div>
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
