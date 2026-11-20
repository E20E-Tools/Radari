import { useI18n } from "@/lib/i18n";
import { StaffSection } from "@/components/StaffSection";
import { PendingCredentialsSection } from "@/components/PendingCredentialsSection";
import { MembersSection } from "@/components/MembersSection";
import { TeamsSection as TeamsPanel } from "@/components/TeamsSection";
import { TechnologyPermissionsSection } from "@/components/TechnologyPermissionsSection";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GroupsPanel } from "@/components/permissions/GroupsPanel";
import { MatrixPanel } from "@/components/permissions/MatrixPanel";
import { AuditPanel } from "@/components/permissions/AuditPanel";
import type { SectionProps } from "../section-props";
import { CommitteeManagersSection } from "@/components/CommitteeManagersSection";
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
      <GuestAccessSettings />
      <PendingCredentialsSection />
      <StaffSection />
      <MembersSection />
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

export function PermissionsSection({ tab, onTab }: SectionProps) {
  const { tx } = useI18n();
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <Tabs value={tab ?? "groups"} onValueChange={onTab} className="manage-cards min-w-0 space-y-4">
      <TabsList className="h-auto flex-wrap gap-1">
        <TabsTrigger value="groups">{tx("Groups")}</TabsTrigger>
        <TabsTrigger value="matrix">{tx("Permission matrix")}</TabsTrigger>
        <TabsTrigger value="rules">{tx("Other rules")}</TabsTrigger>
        <TabsTrigger value="audit">{tx("Change log")}</TabsTrigger>
      </TabsList>
      <TabsContent value="groups" className="min-w-0">
        <GroupsPanel />
      </TabsContent>
      <TabsContent value="matrix" className="min-w-0">
        <MatrixPanel />
      </TabsContent>
      <TabsContent value="rules" className="space-y-6">
        <TechnologyPermissionsSection />
        <FeatureGate feature="governance_committee">
          <CommitteeManagersSection />
        </FeatureGate>
        <AdvancedSettings label={tx("Role reference (documentation only)")}>
          <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Info className="size-4" aria-hidden="true" />
            {tx(
              "This table describes what each role gives by default. Change access in the Permission matrix.",
            )}
          </p>
          <PermissionMatrix />
        </AdvancedSettings>
      </TabsContent>
      <TabsContent value="audit">
        <AuditPanel />
      </TabsContent>
    </Tabs>
  );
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
