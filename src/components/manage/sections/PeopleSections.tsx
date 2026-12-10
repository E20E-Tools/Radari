import { useI18n } from "@/lib/i18n";
import { StaffSection } from "@/components/StaffSection";
import { PendingCredentialsSection } from "@/components/PendingCredentialsSection";
import { MembersSection } from "@/components/MembersSection";
import { TeamsSection as TeamsPanel } from "@/components/TeamsSection";
import { TechnologyPermissionsSection } from "@/components/TechnologyPermissionsSection";
import { GroupsPanel } from "@/components/permissions/GroupsPanel";
import { MatrixPanel } from "@/components/permissions/MatrixPanel";
import { PermissionMatrix } from "@/components/PermissionMatrix";
import { SsoSettings } from "@/components/SsoSettings";
import { GuestAccessSettings } from "@/components/GuestAccessSettings";
import { SecurityViewersSection } from "@/components/SecurityViewersSection";
import { FeatureGate, useFeatures } from "@/lib/feature-provider";
import { useAuth } from "@/lib/auth";
import { Info } from "lucide-react";
import { AdvancedSettings } from "../settings-ui";

export function UsersSection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <div className="manage-cards space-y-6">
      <StaffSection />
      <MembersSection />
      <PendingCredentialsSection />
      <GuestAccessSettings />
    </div>
  );
}

export function TeamsSection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <div className="manage-cards">
      <FeatureGate feature="team_usage">
        <TeamsPanel />
      </FeatureGate>
    </div>
  );
}

export function PermissionGroupsSection() {
  const { isAdmin } = useAuth();
  return isAdmin ? <GroupsPanel /> : null;
}

export function PermissionMatrixSection() {
  const { tx } = useI18n();
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <div className="space-y-6">
      <MatrixPanel />
      <AdvancedSettings label={tx("Default role permissions (reference)")}>
        <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Info className="size-4 shrink-0" aria-hidden="true" />
          {tx("This reference shows the default access each role receives.")}
        </p>
        <PermissionMatrix />
      </AdvancedSettings>
    </div>
  );
}

export function AccessRulesSection() {
  const { isAdmin } = useAuth();
  return isAdmin ? <TechnologyPermissionsSection /> : null;
}

export function SignInSection() {
  const { isAdmin } = useAuth();
  const features = useFeatures();
  if (!isAdmin) return null;
  return (
    <div className="manage-cards space-y-6">
      {/* SSO cards follow the sso switch; admin MFA and sign-up domains always show. */}
      <SsoSettings ssoAllowed={features.allowed("sso")} />
      <FeatureGate feature="security_audit">
        <SecurityViewersSection />
      </FeatureGate>
    </div>
  );
}
