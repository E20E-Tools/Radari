import { useI18n } from "@/lib/i18n";
import { Link, Outlet, useRouter } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { CheckSquare, Gavel, LayoutDashboard, ListChecks, Users } from "lucide-react";
import { PageHeading } from "@/components/PageHeading";
import { ErrorState } from "@/components/analyze/AnalyzePage";
import { Skeleton } from "@/components/ui/skeleton";
import { committeeHomeQuery } from "./query";

const NAV = [
  { to: "/manage/committee", label: "Overview", icon: LayoutDashboard, exact: true },
  { to: "/manage/committee/meetings", label: "Meetings", icon: ListChecks, exact: false },
  { to: "/manage/committee/decisions", label: "Decisions", icon: Gavel, exact: false },
  { to: "/manage/committee/actions", label: "Follow-ups", icon: CheckSquare, exact: false },
  { to: "/manage/committee/members", label: "Members & roles", icon: Users, exact: false },
] as const;

/** Committee shell: heading, section navigation and the access check (server re-checks every call). */
export function CommitteeLayout() {
  const { tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeHomeQuery());
  if (!data.allowed)
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <PageHeading>{tx("Governance committee")}</PageHeading>
        <p className="mt-3 text-sm text-muted-foreground">
          {tx(
            "Only administrators and committee managers can open this section. Ask an administrator to grant you the committee manager role.",
          )}
        </p>
      </div>
    );
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <PageHeading>{tx("Governance committee")}</PageHeading>
      <nav aria-label={tx("Committee sections")} className="mt-4">
        <ul className="flex flex-wrap gap-x-1 border-b border-border">
          {NAV.map((n) => (
            <li key={n.to}>
              <Link
                to={n.to}
                activeOptions={{ exact: n.exact }}
                className="-mb-px inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[status=active]:border-primary data-[status=active]:font-medium data-[status=active]:text-foreground"
              >
                <n.icon aria-hidden="true" className="size-4" />
                {tl(n.label)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-6">
        <Outlet />
      </div>
    </div>
  );
}

export function CommitteeLoading() {
  const { tx } = useI18n();
  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6" aria-busy="true">
      <span className="sr-only">{tx("Loading the governance committee…")}</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-10 w-full" />
      <div className="grid gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

export function CommitteeError({ error }: { error: unknown }) {
  const { tx } = useI18n();
  const router = useRouter();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <ErrorState
        message={
          error instanceof Error && error.message
            ? error.message
            : tx("We couldn't load the committee. Check your connection and try again.")
        }
        onRetry={() => void router.invalidate()}
      />
    </div>
  );
}
