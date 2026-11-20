import { Link } from "@tanstack/react-router";
import { useProposals } from "@/hooks/useProposalCounts";
import { useAuth } from "@/lib/auth";
import { stageLabels } from "@/lib/governance";
import type { TechnologyRequest } from "@/lib/technology-requests";

export function ProposalsOverview() {
  const { user } = useAuth();
  const { data, isPending, isError } = useProposals();
  const list = (requests: TechnologyRequest[]) =>
    requests.length ? (
      <ul className="space-y-2">
        {requests.map((r) => (
          <li key={r.id}>
            <Link
              className="text-primary underline underline-offset-4"
              to="/requests"
              search={{ item: "", tab: r.user_id === user?.id ? "mine" : "review" }}
              hash={`request-${r.id}`}
            >
              {r.payload.name}
            </Link>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-sm text-muted-foreground">{"No requests"}</p>
    );
  return (
    <section
      id="proposals"
      className="space-y-4 rounded-xl border border-border bg-card p-4 text-card-foreground"
    >
      <h2 className="text-xl font-semibold">{"Proposals"}</h2>
      {isPending ? (
        <p role="status">{"Loading…"}</p>
      ) : isError ? (
        <p role="alert">{"Could not load proposals"}</p>
      ) : (
        data && (
          <>
            <h3 className="font-semibold">
              {"Waiting for my review"} ({data.mine.length})
            </h3>
            {list(data.mine)}
            <h3 className="font-semibold text-destructive">
              {"Overdue"} ({data.overdue.length})
            </h3>
            {list(data.overdue)}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.groups.map((g) => (
                <div key={g.stage} className="space-y-2 rounded-lg border border-border p-3">
                  <h3 className="font-semibold">
                    {stageLabels[g.stage][0]} ({g.requests.length})
                  </h3>
                  {list(g.requests)}
                </div>
              ))}
            </div>
          </>
        )
      )}
    </section>
  );
}
