import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { guardFeatureRoute } from "@/lib/feature-provider";
import { GovShell } from "@/components/gov/GovShell";
import { GovError, GovLoading } from "@/components/gov/GovStates";
import { GOV_TABS } from "@/components/gov/tabs";
import { govBoardQuery } from "@/components/gov/query";
import { GOVCOM_LAYOUTS } from "@/lib/page-layouts";

const search = z.object({
  tab: z.enum(GOV_TABS).optional().catch(undefined),
  item: z.string().uuid().optional().catch(undefined),
  meeting: z.string().uuid().optional().catch(undefined),
  /** Layout preview from Settings › Appearance › Page layouts (this tab only). */
  layout: z.enum(GOVCOM_LAYOUTS).optional().catch(undefined),
  /** Part view preview from Settings › Appearance ("team:cards"); validated again when read. */
  view: z
    .string()
    .regex(/^[a-zA-Z]{2,20}:[a-z]{2,20}$/)
    .optional()
    .catch(undefined),
});

// Open to admins, committee managers and members; every server and database call re-checks access.
export const Route = createFileRoute("/_authenticated/manage_/committee")({
  staticData: { sitemap: false, feature: "governance_committee" },
  validateSearch: (s) => search.parse(s),
  beforeLoad: () => guardFeatureRoute("governance_committee"),
  loader: ({ context }) => {
    void context.queryClient.ensureQueryData(govBoardQuery()).catch(() => {});
  },
  pendingMs: 0,
  pendingComponent: GovLoading,
  errorComponent: GovError,
  head: () => {
    const description =
      "Pipeline, meetings, decisions, execution, targets, team and reports of the technology governance committee.";
    return {
      meta: [
        { title: "Governance committee" },
        { name: "description", content: description },
        { name: "robots", content: "noindex" },
        { property: "og:title", content: "Governance committee" },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: GovShell,
});
