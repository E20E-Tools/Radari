import { createFileRoute } from "@tanstack/react-router";
import { AgendaItemPage } from "@/components/committee/AgendaItemPage";
import { committeeItemQuery } from "@/components/committee/query";
import { committeeHead } from "@/components/committee/head";

export const Route = createFileRoute("/_authenticated/manage_/committee/items/$itemId")({
  staticData: { sitemap: false },
  loader: ({ context, params }) => {
    void context.queryClient.ensureQueryData(committeeItemQuery(params.itemId)).catch(() => {});
  },
  head: () =>
    committeeHead(
      "Agenda item",
      "Everything needed to decide one agenda item: technology, proposal, assessment, discussion and the vote.",
    ),
  component: function ItemRoute() {
    const { itemId } = Route.useParams();
    return <AgendaItemPage id={itemId} />;
  },
});
