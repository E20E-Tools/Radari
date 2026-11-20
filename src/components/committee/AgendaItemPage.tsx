import { useI18n } from "@/lib/i18n";
import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { applyState } from "@/lib/committee-flow";
import { committeeItemQuery } from "./query";
import { ApplyBadge, MeetingBadge, OutcomeBadge } from "./ui";
import { ConflictsPanel } from "./AgendaCirculation";
import { DecisionPanel } from "./AgendaDecisionPanel";
import {
  TechnologyPanel,
  ProposalPanel,
  WhyPanel,
  DiscussionPanel,
  LinksPanel,
} from "./AgendaItemPanels";

/** Everything needed to decide one agenda item, then one clear decision panel. */
export function AgendaItemPage({ id }: { id: string }) {
  const { tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeItemQuery(id));
  const { item, detail } = data;
  const ordered = [...detail.agenda].sort((a, b) => a.sort - b.sort);
  const at = ordered.findIndex((a) => a.id === item.id);
  const prev = ordered[at - 1];
  const next = ordered[at + 1];
  return (
    <div className="space-y-6">
      <nav
        aria-label={tx("Agenda navigation")}
        className="flex flex-wrap items-center gap-2 text-sm"
      >
        <Link
          to="/manage/committee/meetings/$meetingId"
          params={{ meetingId: detail.meeting.id }}
          className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> {tl(detail.meeting.title)}
        </Link>
        <MeetingBadge status={detail.meeting.status} />
        <span className="ms-auto text-muted-foreground">
          {tx("Item {v} of {length}", { v: at + 1, length: ordered.length })}
        </span>
        {prev && (
          <Button asChild size="sm" variant="outline">
            <Link to="/manage/committee/items/$itemId" params={{ itemId: prev.id }}>
              <ArrowLeft aria-hidden="true" /> {tx("Previous")}
              <span className="sr-only">: {tl(prev.title)}</span>
            </Link>
          </Button>
        )}
        {next && (
          <Button asChild size="sm" variant="outline">
            <Link to="/manage/committee/items/$itemId" params={{ itemId: next.id }}>
              {tx("Next")}
              <span className="sr-only">: {tl(next.title)}</span> <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        )}
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 font-display text-xl font-semibold text-foreground [overflow-wrap:anywhere]">
          {tl(item.title)}
        </h2>
        <OutcomeBadge outcome={item.outcome} />
        {item.outcome && applyState(item) !== "none" && <ApplyBadge state={applyState(item)} />}
      </div>
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <TechnologyPanel data={data} />
          <ProposalPanel data={data} />
          <WhyPanel data={data} />
          <ConflictsPanel data={data} />
          <DiscussionPanel data={data} />
          <LinksPanel data={data} />
        </div>
        <div className="space-y-6 lg:col-span-2">
          <DecisionPanel data={data} />
        </div>
      </div>
    </div>
  );
}
