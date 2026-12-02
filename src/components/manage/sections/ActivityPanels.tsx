import { useAuth } from "@/lib/auth";
import { FeatureGate } from "@/lib/feature-provider";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { AuditPanel } from "@/components/permissions/AuditPanel";
import { UnmetSearchesReport } from "@/components/insights/UnmetSearchesReport";
import { FeedbackReport } from "@/components/insights/FeedbackReport";

/** Activity & reports → Permission changes (was Permissions → Change log). */
export function PermissionChangesPanel() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return <AuditPanel />;
}

/** Activity & reports → Unmet searches (was Search & feedback). */
export function UnmetSearchesPanel() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <FeatureGate feature="unmet_searches">
      <AdminMfaRequired>
        <UnmetSearchesReport />
      </AdminMfaRequired>
    </FeatureGate>
  );
}

/** Activity & reports → Page feedback (was Search & feedback). */
export function PageFeedbackPanel() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <FeatureGate feature="tech_feedback">
      <AdminMfaRequired>
        <FeedbackReport />
      </AdminMfaRequired>
    </FeatureGate>
  );
}
