import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RequestWorkspace } from "@/components/requests/RequestWorkspace";
import { RequestsCenter, type RequestsTab } from "@/components/requests/RequestsCenter";
import { ErrorState } from "@/components/analyze/AnalyzePage";
import { getRequestWorkspaceAccess } from "@/lib/request-workspace.functions";
import { useI18n } from "@/lib/i18n";

export type { RequestsTab };

/** Single requests centre; the versioned workspace replaces it only once its policy RPCs are installed. */
export function TechnologyRequests({
  initialItem = "",
  initialName = "",
  initialTab,
}: {
  initialItem?: string;
  initialName?: string;
  initialTab?: RequestsTab | undefined;
}) {
  const loadWorkspaceAccess = useServerFn(getRequestWorkspaceAccess);
  const { tx } = useI18n();
  const workspaceAccess = useQuery({
    queryKey: ["request-workspace-access"],
    queryFn: () => loadWorkspaceAccess(),
    retry: false,
  });
  if (workspaceAccess.data?.installed)
    return (
      <RequestWorkspace
        access={workspaceAccess.data}
        initialItem={initialItem}
        initialName={initialName}
        initialTab={initialTab}
      />
    );
  if (workspaceAccess.isError)
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <ErrorState
          message={tx("Could not verify request permissions.")}
          onRetry={() => void workspaceAccess.refetch()}
        />
      </div>
    );
  return (
    <RequestsCenter initialItem={initialItem} initialName={initialName} initialTab={initialTab} />
  );
}
