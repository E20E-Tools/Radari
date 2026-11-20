import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, ExternalLink, Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { OUTCOME_LABELS, PROPOSAL_LABELS, ringName, type MeetingPack } from "@/lib/committee";
import { committeePackQuery } from "./query";
import { IcsButton } from "./MeetingTools";
import { MeetingBadge } from "./ui";
import { fmtDate } from "./format";

/** Opens the browser print dialog (Save as PDF keeps Arabic shaping and right-to-left layout). */
export function PrintButton({ title }: { title: string }) {
  const { tx } = useI18n();
  return (
    <Button
      size="sm"
      className="print:hidden"
      onClick={async () => {
        await document.fonts.ready;
        const prev = document.title;
        document.title = title;
        window.print();
        document.title = prev;
      }}
    >
      <Printer aria-hidden="true" /> {tx("Print or save as PDF")}
    </Button>
  );
}

/** Pre-read pack for one meeting: agenda, proposals, current ring, assessment, links, files and earlier decisions. */
export function PrePackPage({ id }: { id: string }) {
  const { data: p } = useSuspenseQuery(committeePackQuery(id));
  return <PackView p={p} />;
}

function PackView({ p }: { p: MeetingPack }) {
  const { tx, tl } = useI18n();
  const m = p.meeting;
  return (
    <article className="committee-print mx-auto max-w-4xl space-y-6" aria-labelledby="pack-title">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {p.manager ? (
          <Link
            to="/manage/committee/meetings/$meetingId"
            params={{ meetingId: m.id }}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" className="size-4" /> {tx("Back to the meeting")}
          </Link>
        ) : (
          <Link
            to="/committee-votes"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" className="size-4" /> {tx("My committee votes")}
          </Link>
        )}
        <div className="ms-auto flex flex-wrap gap-2">
          <IcsButton
            meeting={m}
            agenda={p.items.map((i) => i.title)}
            minutesPerItem={p.minutesPerItem}
          />
          <PrintButton title={`${tx("Pre-read pack")} — ${m.title}`} />
        </div>
      </div>
      <header className="space-y-1 border-b border-border pb-4">
        <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          {tx("Pre-read pack")}
        </p>
        <h1
          id="pack-title"
          className="font-display text-2xl font-semibold [overflow-wrap:anywhere]"
        >
          {tl(m.title)}
        </h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <MeetingBadge status={m.status} />
          {fmtDate(m.meetsAt, true)}
          {m.location ? ` · ${m.location}` : ""}
          {m.periodLabel ? ` · ${m.periodLabel}` : ""}
        </p>
        <p className="text-xs text-muted-foreground">
          {tx("For committee members only. Votes, attendance and comments are not included.")}
        </p>
      </header>
      <section aria-labelledby="pack-agenda">
        <h2 id="pack-agenda" className="font-display text-lg font-semibold">
          {tx("Agenda")}
        </h2>
        {p.items.length ? (
          <ol className="mt-2 list-decimal space-y-1 ps-6 text-sm">
            {p.items.map((i) => (
              <li key={i.id}>
                <a href={`#pack-${i.id}`} className="underline-offset-4 hover:underline">
                  {tl(i.title)}
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            {tx("This meeting has no agenda items.")}
          </p>
        )}
      </section>
      {p.items.map((i, n) => (
        <section
          key={i.id}
          id={`pack-${i.id}`}
          aria-labelledby={`pack-h-${i.id}`}
          className="space-y-3 rounded-xl border border-border bg-card p-4 [break-inside:avoid]"
        >
          <h2
            id={`pack-h-${i.id}`}
            className="font-display text-lg font-semibold [overflow-wrap:anywhere]"
          >
            {n + 1}. {tl(i.title)}
          </h2>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">{tx("Current ring")}</dt>
            <dd>{i.currentRing ? ringName(i.currentRing) : tx("Not on the radar")}</dd>
            <dt className="text-muted-foreground">{tx("Proposal")}</dt>
            <dd>
              {i.proposal ? (
                <>
                  {tl(PROPOSAL_LABELS[i.proposal])}
                  {(i.proposal === "move" || i.proposal === "add") && i.proposalRing
                    ? ` · ${tx("to {v}", { v: ringName(i.proposalRing) })}`
                    : ""}
                  {i.proposalNote.trim() && (
                    <span className="mt-1 block whitespace-pre-line text-muted-foreground">
                      {i.proposalNote}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">{tx("No proposal set yet.")}</span>
              )}
            </dd>
            <dt className="text-muted-foreground">{tx("Assessment")}</dt>
            <dd>
              {i.assessment ? (
                <>
                  {i.assessment.score !== null && (
                    <span className="font-medium">
                      {tx("Score {score}", { score: i.assessment.score.toFixed(1) })}
                    </span>
                  )}
                  {i.assessment.updatedAt && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {fmtDate(i.assessment.updatedAt)}
                    </span>
                  )}
                  {i.assessment.summary && (
                    <span className="mt-1 block whitespace-pre-line">{i.assessment.summary}</span>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">{tx("No approved assessment.")}</span>
              )}
            </dd>
          </dl>
          {(i.links.length > 0 || i.files.length > 0) && (
            <div className="text-sm">
              <h3 className="font-medium">{tx("Links and attachments")}</h3>
              <ul className="mt-1 space-y-1">
                {i.links.map((l) => (
                  <li key={l.url}>
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 break-all text-primary underline-offset-2 hover:underline"
                    >
                      {l.title} <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
                    </a>
                  </li>
                ))}
                {i.files.map((f) => (
                  <li key={f.url}>
                    <a
                      href={f.url}
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 break-all text-primary underline-offset-2 hover:underline"
                    >
                      {f.name} <Download aria-hidden="true" className="size-3.5 shrink-0" />
                    </a>
                  </li>
                ))}
              </ul>
              {i.files.length > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {tx("Attachment links expire after 15 minutes; reload the pack for new ones.")}
                </p>
              )}
            </div>
          )}
          <div className="text-sm">
            <h3 className="font-medium">{tx("Previous committee decisions")}</h3>
            {i.previous.length ? (
              <ul className="mt-1 space-y-1">
                {i.previous.map((x, k) => (
                  <li key={k}>
                    <span className="font-medium">
                      {x.outcome ? tl(OUTCOME_LABELS[x.outcome]) : "—"}
                    </span>
                    {x.fromRing || x.toRing
                      ? ` · ${ringName(x.fromRing)} $→ ${ringName(x.toRing)}`
                      : ""}{" "}
                    <span className="text-muted-foreground">
                      · {fmtDate(x.decidedOn)} · {tl(x.meetingTitle)}
                    </span>
                    {x.rationale && (
                      <span className="block text-muted-foreground">{x.rationale}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-muted-foreground">
                {tx("No earlier committee decision on this technology.")}
              </p>
            )}
          </div>
        </section>
      ))}
    </article>
  );
}
