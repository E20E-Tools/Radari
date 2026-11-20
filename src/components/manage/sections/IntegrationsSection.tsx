import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { IntegrationCenter } from "@/components/IntegrationCenter";
import { FeatureGate } from "@/lib/feature-provider";
import type { SectionProps } from "../section-props";

export default function IntegrationsSection({ tab, onTab }: SectionProps) {
  return (
    <FeatureGate feature="integrations_center">
      <AdminMfaRequired>
        <IntegrationCenter tab={tab} onTab={onTab} />
      </AdminMfaRequired>
    </FeatureGate>
  );
}
