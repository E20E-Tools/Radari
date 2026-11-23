import { Link } from "@tanstack/react-router";
import { AlertTriangle } from "lucide-react";
import { useProposals } from "@/hooks/useProposalCounts";
import { useAuth } from "@/lib/auth";
import { stageLabels } from "@/lib/governance";
import type { TechnologyRequest } from "@/lib/technology-requests";

/** Compact request pipeline: one count per stage, names only where there is work. */
export function ProposalsOverview() {
  const { user } = useAuth();
  const { data, isPending, isError } = useProposals();
  const link = (r: TechnologyRequest) => (
    <Link
      className="text-primary underline underline-offset-4"
      to="/requests"
      search={{ item: "", tab: r.user_id === user?.id ? "mine" : "review" }}
      hash={`request-${r.id}`}
    >
      {r.payload.name}
    </Link>
  );
  const names = (requests: TechnologyRequest[]) => (
    <ul className="mt-1 space-y-0.5 text-sm">
      {requests.slice(0, 3).map((r) => (
        <li key={r.id} className="truncate">
          {link(r)}
        </li>
      ))}
      {requests.length > 3 && (
        <li className="text-xs text-muted-foreground">{`+${requests.length - 3} more`}</li>
      )}
    </ul>
  );
  return (
    <section
      id="proposals"
      aria-labelledby="proposals-title"
      className="space-y-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="proposals-title" className="text-base font-semibold">
          {"Proposals"}
        </h2>
        <Link
          to="/requests"
          search={{ item: "", tab: "review" }}
          className="inline-flex min-h-6 items-center text-sm text-primary underline-offset-4 hover:underline"
        >
          {"Open requests"}
        </Link>
      </div>
      {isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {"Loading…"}
        </p>
      ) : isError ? (
        <p role="alert" className="text-sm text-destructive">
          {"Could not load proposals"}
        </p>
      ) : (
        data && (
          <>
            {(data.mine.length > 0 || data.overdue.length > 0) && (
              <div className="grid gap-3 sm:grid-cols-2">
                {data.mine.length > 0 && (
                  <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
                    <h3 className="text-sm font-semibold">
                      {"Waiting for my review"} ({data.mine.length})
                    </h3>
                    {names(data.mine)}
                  </div>
                )}
                {data.overdue.length > 0 && (
                  <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                      <AlertTriangle className="size-4 text-destructive" aria-hidden />
                      {"Overdue"} ({data.overdue.length})
                    </h3>
                    {names(data.overdue)}
                  </div>
                )}
              </div>
            )}
            <ol
              className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"
              aria-label={"Stages"}
            >
              {data.groups.map((g) => (
                <li
                  key={g.stage}
                  className={`min-w-0 rounded-lg border p-3 ${
                    g.requests.length ? "border-border" : "border-dashed border-border"
                  }`}
                >
                  <div className="text-xs text-muted-foreground">{stageLabels[g.stage][0]}</div>
                  <div
                    className={`text-xl font-semibold tabular-nums ${g.requests.length ? "" : "text-muted-foreground"}`}
                  >
                    {g.requests.length}
                  </div>
                  {g.requests.length > 0 && names(g.requests)}
                </li>
              ))}
            </ol>
          </>
        )
      )}
    </section>
  );
}
