import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { IntegrationCenter } from "@/components/IntegrationCenter";
import { FeatureGate } from "@/lib/feature-provider";
import type { SectionProps } from "../section-props";

/** Settings → Integrations: code and work tracking, directory, API and Git sync, references. */
export default function IntegrationsSection({ tab, onTab }: SectionProps) {
  return (
    <FeatureGate feature="integrations_center">
      <AdminMfaRequired>
        <IntegrationCenter tab={tab} onTab={onTab} only={["dev", "directory", "api", "refs"]} />
      </AdminMfaRequired>
    </FeatureGate>
  );
}

/** Settings → Notifications & email → Channels: team channels, webhooks, digest, embed and chat bot. */
export function NotificationChannelsSection() {
  return (
    <FeatureGate feature="integrations_center">
      <AdminMfaRequired>
        <IntegrationCenter only={["notify"]} />
      </AdminMfaRequired>
    </FeatureGate>
  );
}
