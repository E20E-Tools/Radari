import { useI18n } from "@/lib/i18n";
import { WeeklyDigestPreference } from "@/components/WeeklyDigest";
import { RequestEmailPreference } from "@/components/requests/RequestEmailPreference";
import { FeatureGate } from "@/lib/feature-provider";
import { SettingsCard } from "@/components/manage/settings-ui";

/**
 * A person's own email choices: the weekly digest and request updates. Shown on the
 * Notifications page, and in Settings → My notifications only while that page is off.
 */
export function PersonalEmailPreferences() {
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
