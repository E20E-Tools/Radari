import { useI18n } from "@/lib/i18n";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeading } from "@/components/PageHeading";
import { InfoTip } from "@/components/analyze/parts";
import { ERROR_RETENTION_DAYS } from "@/lib/error-monitoring";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { getMonitoringAccess } from "@/lib/monitoring.functions";
import { Errors } from "./monitoring/Errors";
import { Services } from "./monitoring/Services";
import { Jobs } from "./monitoring/Jobs";

export function MonitoringPage() {
  const { tx } = useI18n();
  const loadAccess = useServerFn(getMonitoringAccess);
  const access = useQuery({ queryKey: ["monitoring-access"], queryFn: () => loadAccess() });
  return (
    <AdminMfaRequired>
      <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {/* Visible title and intro removed for a cleaner page (owner request); title kept for screen readers. */}
        <PageHeading className="sr-only">{tx("Monitoring")}</PageHeading>
        {/* Retention stays findable without the old intro paragraph. */}
        <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
          {tx("Data retention")}
          <InfoTip
            text={tx(
              "Error records and check history are kept for {ERROR_RETENTION_DAYS} days. Sensitive values are removed before anything is stored.",
              { ERROR_RETENTION_DAYS },
            )}
          />
        </p>
        {access.isLoading && (
          <p className="text-sm text-muted-foreground">{tx("Checking access…")}</p>
        )}
        {access.error && (
          <p className="text-sm text-destructive">{tx("Unable to check access.")}</p>
        )}
        {access.data && !access.data.allowed && (
          <p className="text-sm text-muted-foreground">
            {tx(
              "You do not have access to monitoring. Ask an administrator to add you as a security viewer.",
            )}
          </p>
        )}
        {access.data?.admin && (
          <p className="text-sm">
            <Link to="/dependency-monitoring" className="text-primary underline">
              {tx("View dependency scan results")}
            </Link>
          </p>
        )}
        {access.data?.allowed && (
          <Tabs defaultValue="services">
            <TabsList>
              <TabsTrigger value="services">{tx("Services")}</TabsTrigger>
              <TabsTrigger value="errors">{tx("Errors")}</TabsTrigger>
              {access.data.admin && <TabsTrigger value="jobs">{tx("Scheduled jobs")}</TabsTrigger>}
            </TabsList>
            <TabsContent value="services">
              <Services admin={access.data.admin} />
            </TabsContent>
            <TabsContent value="errors">
              <Errors admin={access.data.admin} />
            </TabsContent>
            {access.data.admin && (
              <TabsContent value="jobs">
                <Jobs />
              </TabsContent>
            )}
          </Tabs>
        )}
      </div>
    </AdminMfaRequired>
  );
}
