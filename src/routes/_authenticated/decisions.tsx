import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/button";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { getPublicDecisions } from "@/lib/gov.functions";
import { OUTCOME_LABEL } from "@/lib/gov";
import { useRadarStore } from "@/lib/radar-store";
import { Empty, Field, OutcomeBadge } from "@/components/gov/ui";
import { fieldClass, fmt } from "@/components/gov/ui-helpers";

export const Route = createFileRoute("/_authenticated/decisions")({
  staticData: { sitemap: false, feature: "governance_committee" },
  validateSearch: (s) =>
    z.object({ tech: z.string().max(200).optional().catch(undefined) }).parse(s),
  beforeLoad: () => guardFeatureRoute("governance_committee"),
  head: () => ({
    meta: [
      { title: "Committee decisions — Tech Radar" },
      {
        name: "description",
        content: "What the technology governance committee decided, and why.",
      },
      { property: "og:title", content: "Committee decisions — Tech Radar" },
      { property: "og:description", content: "The public log of governance committee decisions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Decisions,
});

/** Public decision log for every signed-in person: decisions and reasons, never votes or names. */
function Decisions() {
  const { tech } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { items } = useRadarStore();
  const load = useServerFn(getPublicDecisions);
  const q = useQuery({
    queryKey: ["gov-public-decisions", tech ?? "all"],
    queryFn: () => load({ data: { technologyId: tech ?? null } }),
  });
  const [text, setText] = useState("");
  const [outcome, setOutcome] = useState("");
  const name = (id: string | null) => (id ? (items.find((i) => i.id === id)?.name ?? id) : null);
  const list = (q.data ?? []).filter(
    (d) =>
      (!outcome || d.outcome === outcome) &&
      (!text.trim() ||
        `GOV-${d.ref} ${d.title} ${d.decision} ${name(d.technology_id) ?? ""}`
          .toLowerCase()
          .includes(text.trim().toLowerCase())),
  );
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <PageHeading>Committee decisions</PageHeading>
      <p className="mt-1 text-sm text-muted-foreground">
        What the technology governance committee decided and why. Votes and the names of members are
        not shown.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <Field label="Search">
          <input
            className={`${fieldClass} w-64`}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Field label="Outcome">
          <select
            className={fieldClass}
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
          >
            <option value="">All</option>
            {["approved", "approved_with_conditions", "rejected"].map((k) => (
              <option key={k} value={k}>
                {OUTCOME_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        {tech && (
          <Button variant="outline" size="sm" onClick={() => void navigate({ search: {} })}>
            Showing {name(tech)} — show all
          </Button>
        )}
      </div>
      <div className="mt-4">
        {q.isPending ? (
          <p className="text-sm text-muted-foreground">Loading decisions…</p>
        ) : q.isError ? (
          <p role="alert" className="text-sm text-destructive">
            The decision log could not be loaded.
          </p>
        ) : list.length ? (
          <ul className="space-y-3">
            {list.map((d) => (
              <li
                key={`${d.ref}-${d.decided_at}`}
                className="rounded-xl border border-border bg-card p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    GOV-{d.ref} · {d.title}
                  </p>
                  <OutcomeBadge outcome={d.outcome} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {fmt(d.decided_at)}
                  {d.technology_id && (
                    <>
                      {" · "}
                      <Link
                        to="/tech/$itemId"
                        params={{ itemId: d.technology_id }}
                        className="underline"
                      >
                        {name(d.technology_id)}
                      </Link>
                      {d.proposed_ring &&
                        ` → ${d.proposed_ring}${d.applied ? "" : " (not yet applied)"}`}
                    </>
                  )}
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm">{d.decision}</p>
                {d.consequences && (
                  <p className="mt-1 text-sm text-muted-foreground">{d.consequences}</p>
                )}
                {d.conditions && (
                  <p className="mt-1 text-sm">
                    <span className="font-medium">Conditions:</span> {d.conditions}
                    {d.condition_expires && ` (until ${fmt(d.condition_expires)})`}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No decisions yet">
            Committee decisions appear here once they are recorded.
          </Empty>
        )}
      </div>
    </div>
  );
}
