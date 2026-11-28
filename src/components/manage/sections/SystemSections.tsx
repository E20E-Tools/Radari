import { useI18n } from "@/lib/i18n";
import { RateLimitSection } from "@/components/RateLimitSection";
import { dependencyCheck } from "@/lib/security-checklist";
import { Activity, PackageSearch, ShieldCheck } from "lucide-react";
import { SettingRow, SettingsCard, SettingsLinkCard } from "../settings-ui";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { FeatureSwitches } from "@/components/FeatureSwitches";
import { ReportPage } from "@/components/ReportPage";
import { QuarterlyReportCard } from "@/components/QuarterlyReportCard";
import { useSecurityLink } from "@/hooks/useSecurityLink";
import { useMonitoringLink } from "@/hooks/useMonitoringLink";
import { FeatureGate, useFeatures } from "@/lib/feature-provider";
import { useAuth } from "@/lib/auth";
import { useDependencyStatus } from "../use-dependency-status";
import { EvaluationReminderSettings } from "@/components/EvaluationReminderSettings";

export function FeaturesSection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <AdminMfaRequired>
      <div className="manage-cards">
        <FeatureSwitches />
        <EvaluationReminderSettings />
      </div>
    </AdminMfaRequired>
  );
}

export function MonitoringSection() {
  const { tl, tx } = useI18n();
  const { isAdmin, user } = useAuth();
  const features = useFeatures();
  const security = useSecurityLink(!!user);
  const monitoring = useMonitoringLink(!!user);
  const depsOn = isAdmin && features.allowed("dependency_monitoring");
  const deps = useDependencyStatus(depsOn);
  const dep = dependencyCheck(deps);
  const depStatus = `${dep.label} — ${dep.detail}`;
  if (!security && !monitoring && !depsOn && !isAdmin)
    return (
      <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
        {tx("No monitoring pages are switched on for your account.")}
      </p>
    );
  return (
    <div className="space-y-6">
      {depsOn && (
        <SettingsCard
          title={tx("Status")}
          description={tx("Current state of the monitored areas.")}
        >
          <SettingRow label={tx("Dependency scan")} hint={tl(dep.detail)}>
            <span className="text-sm font-medium">{tl(dep.label)}</span>
          </SettingRow>
        </SettingsCard>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {security && (
          <SettingsLinkCard
            to="/security"
            icon={ShieldCheck}
            title={tx("Security audit")}
            text={tx("Sign-ins, permission changes and other security events.")}
          />
        )}
        {monitoring && (
          <SettingsLinkCard
            to="/monitoring"
            icon={Activity}
            title={tx("Error & service monitoring")}
            text={tx("Application errors and service health checks.")}
          />
        )}
        {depsOn && (
          <SettingsLinkCard
            to="/dependency-monitoring"
            icon={PackageSearch}
            title={tx("Dependency monitoring")}
            text={tx("Known vulnerabilities in the app's packages.")}
            status={depStatus}
          />
        )}
      </div>
      {/* Public API abuse protection (distinct from AI quotas and spending). */}
      {isAdmin && <RateLimitSection />}
    </div>
  );
}

export function ReportsActivitySection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <FeatureGate feature="reports_activity">
      <AdminMfaRequired>
        <div className="space-y-6">
          {/* Jump links: the report views sit below the long quarterly report cards. */}
          <nav aria-label="On this page" className="flex flex-wrap gap-2 text-sm">
            <a
              href="#report-views"
              className="inline-flex min-h-9 items-center rounded-full border border-border px-3 font-medium hover:border-primary"
            >
              Reports and charts
            </a>
            <a
              href="#quarterly-report"
              className="inline-flex min-h-9 items-center rounded-full border border-border px-3 font-medium hover:border-primary"
            >
              Quarterly report
            </a>
          </nav>
          <div id="quarterly-report" className="scroll-mt-24">
            <QuarterlyReportCard showSchedule />
          </div>
          <div id="report-views" className="scroll-mt-24">
            <ReportPage embedded />
          </div>
        </div>
      </AdminMfaRequired>
    </FeatureGate>
  );
}
