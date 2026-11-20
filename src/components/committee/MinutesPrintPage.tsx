import { Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { generateMinutesDraft } from "@/lib/committee-minutes-draft";
import { committeeMeetingQuery } from "./query";
import { PrintButton } from "./PrePackPage";

/** Printable minutes: the saved draft, or a generated one when nothing was saved yet. */
export function MinutesPrintPage({ id }: { id: string }) {
  const { tx } = useI18n();
  const { data: d } = useSuspenseQuery(committeeMeetingQuery(id));
  const en = d.minutes?.en.trim() || generateMinutesDraft(d, "en");
  return (
    <article className="committee-print mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Link
          to="/manage/committee/meetings/$meetingId"
          params={{ meetingId: id }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> {tx("Back to the meeting")}
        </Link>
        <span className="ms-auto" />
        <PrintButton title={`${tx("Minutes")} — ${d.meeting.title}`} />
      </div>
      {!d.minutes && (
        <p
          className="rounded-lg border border-warning/60 bg-warning/10 p-3 text-sm print:hidden"
          role="status"
        >
          {tx("No minutes draft was saved yet; this is generated from what was recorded.")}
        </p>
      )}
      <section
        lang="en"
        dir="ltr"
        className="whitespace-pre-wrap break-words rounded-xl border border-border bg-card p-4 text-sm leading-relaxed [overflow-wrap:anywhere]"
      >
        {en}
      </section>
    </article>
  );
}
