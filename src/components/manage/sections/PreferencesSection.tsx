import { useI18n } from "@/lib/i18n";
import { WeeklyDigestPreference } from "@/components/WeeklyDigest";
import { RequestEmailPreference } from "@/components/requests/RequestEmailPreference";
import { FeatureGate } from "@/lib/feature-provider";
import { SettingsCard } from "../settings-ui";

/** Personal notifications. Your look lives in Settings → Appearance. */
export default function PreferencesSection() {
  const { tx } = useI18n();
  return (
    <div className="space-y-4">
      <FeatureGate feature="weekly_digest">
        <SettingsCard
          title={tx("Weekly digest")}
          description={tx("Only you — your own notification choices.")}
        >
          <WeeklyDigestPreference />
        </SettingsCard>
      </FeatureGate>
      <FeatureGate feature="requests">
        <SettingsCard
          layout="stack"
          title={tx("Request updates")}
          description={tx("In-app notices always arrive; email is optional.")}
        >
          <RequestEmailPreference />
        </SettingsCard>
      </FeatureGate>
    </div>
  );
}
