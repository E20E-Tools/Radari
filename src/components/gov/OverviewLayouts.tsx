/**
 * GovCom overview in the Mission Control and Board Room layouts. Same model, links and
 * permissions as the classic overview (overviewModel); only the arrangement differs.
 */
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowRight, CalendarDays, Check } from "lucide-react";
import type { GovBoard } from "@/lib/gov.functions";
import { daysUntil, ITEM_KIND_LABEL, MEETING_STEPS, OUTCOME_LABEL, stepIndex } from "@/lib/gov";
import { Pill } from "./ui";
import { fmt, useNames } from "./ui-helpers";
import { overviewModel, type Attention } from "./overview-model";

const dark = { background: "oklch(0.2 0.03 160)", color: "oklch(0.96 0.02 160)" };
const darkMuted = "text-[oklch(0.84_0.04_160)]";
const card = "rounded-2xl border border-border bg-card p-5 text-card-foreground";

function MeetingSteps({ stage, onDark }: { stage: string; onDark: boolean }) {
  const at = stepIndex(stage as never);
  return (
    <ol aria-label="Meeting steps" className="grid grid-cols-5 gap-2">
      {MEETING_STEPS.map((s, i) => (
        <li key={s.stage} className="flex min-w-0 flex-col gap-1.5">
          <span
            aria-hidden="true"
            className={`h-1.5 rounded-full ${i <= at ? "bg-success" : onDark ? "bg-white/20" : "bg-muted"}`}
          />
          <span
            className={`truncate text-xs ${i === at ? "font-semibold" : onDark ? darkMuted : "text-muted-foreground"}`}
          >
            {s.label}
            {i === at && <span className="sr-only"> (current step)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function AttentionList({ items }: { items: Attention[] }) {
  if (!items.length)
    return (
      <div className="flex items-center gap-3 rounded-xl bg-success/10 p-4">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-success text-white"
        >
          <Check className="size-4" />
        </span>
        <div>
          <p className="font-medium">Nothing overdue</p>
          <p className="text-sm text-muted-foreground">
            Deadlines, actions, reviews and expiries are all in order.
          </p>
        </div>
      </div>
    );
  return (
    <ul className="divide-y divide-border">
      {items.map((a) => (
        <li key={a.key} className="flex flex-wrap items-start gap-2 py-2.5 text-sm">
          <Pill tone={a.tone} icon={AlertTriangle} className="mt-0.5 w-32 justify-center">
            {a.label}
          </Pill>
          <span className="min-w-0 flex-1">{a.text}</span>
          <Link
            to="/manage/committee"
            search={{ tab: a.tab as never, ...(a.item ? { item: a.item } : {}) }}
            className="inline-flex min-h-6 shrink-0 items-center text-xs underline"
          >
            Open
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Summary({ o }: { o: ReturnType<typeof overviewModel> }) {
  const parts = [
    o.open.length === 1 ? "1 proposal waiting" : `${o.open.length} proposals waiting`,
    o.late.length ? `${o.late.length} past the deadline` : "nothing past the deadline",
  ];
  if (o.nextMeeting) {
    const d = daysUntil(o.nextMeeting.scheduled_at, o.now);
    parts.push(d <= 0 ? "a board is due today" : `next board in ${d} day${d === 1 ? "" : "s"}`);
  }
  const s = parts.join(", ");
  return <p className="text-base text-muted-foreground">{s[0]!.toUpperCase() + s.slice(1)}.</p>;
}

/* --------------------------------- Mission Control --------------------------------- */

export function MissionOverview({ board }: { board: GovBoard }) {
  const names = useNames(board);
  const o = overviewModel(board, names);
  const m = o.nextMeeting;
  const days = m ? daysUntil(m.scheduled_at, o.now) : null;
  const stageItems: Record<string, typeof board.items> = {
    Request: board.items.filter((i) => i.status === "submitted"),
    Prepare: board.items.filter((i) => i.status === "in_review"),
    Meeting: board.items.filter((i) => i.status === "scheduled" || i.status === "in_circulation"),
  };
  const stageNote: Record<string, string> = {
    Request: "New proposals",
    Prepare: "Papers and briefs",
    Meeting: "On an agenda",
    Decision: "Voted and recorded",
    Execution: "Actions under way",
    Measure: "Results against targets",
  };
  return (
    <div className="space-y-6">
      <Summary o={o} />
      {m ? (
        <section
          aria-labelledby="gov-next"
          className="grid gap-6 rounded-3xl p-6 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center"
          style={dark}
        >
          <div className="text-center md:border-e md:border-white/15 md:pe-6">
            <span className="block font-display text-6xl font-semibold leading-none tabular-nums text-success">
              {Math.max(0, days ?? 0)}
            </span>
            <span className={`text-sm ${darkMuted}`}>
              {days !== null && days <= 0 ? "due today" : "days to go"}
            </span>
          </div>
          <div className="min-w-0 space-y-3">
            <h2 id="gov-next" className="font-display text-2xl font-semibold">
              {m.title} · {fmt(m.scheduled_at)}
            </h2>
            <MeetingSteps stage={m.stage} onDark />
            <p className={`text-sm ${darkMuted}`}>
              {o.agenda.length
                ? `${o.agenda.length} agenda item${o.agenda.length === 1 ? "" : "s"}: ${o.agenda
                    .slice(0, 2)
                    .map((i) => i.title)
                    .join(", ")}${o.agenda.length > 2 ? "…" : ""}`
                : "No agenda items yet."}
            </p>
          </div>
          <Link
            to="/manage/committee"
            search={{ tab: "meetings", meeting: m.id }}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-card px-5 font-semibold text-card-foreground"
          >
            Open the meeting <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </section>
      ) : (
        <section className={card}>
          <h2 className="font-display text-lg font-semibold">No meeting planned</h2>
          <p className="text-sm text-muted-foreground">Plan one from the Meetings screen.</p>
        </section>
      )}

      <section aria-labelledby="gov-pipe" className={card}>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="gov-pipe" className="font-display text-xl font-semibold">
            Pipeline
          </h2>
          <span className="text-sm text-muted-foreground">
            From request to measured result · {board.settings?.decision_sla_days ?? 14}-day decision
            deadline
          </span>
        </div>
        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {o.journey.map((j) => {
            const items = stageItems[j.label] ?? [];
            const busy = j.count > 0;
            return (
              <li
                key={j.label}
                className={`flex min-w-0 flex-col gap-2 rounded-xl p-3 ${busy ? "border border-success/40 bg-success/10" : "border border-dashed border-border"}`}
              >
                <Link
                  to="/manage/committee"
                  search={{ tab: j.tab as never }}
                  className="flex items-center justify-between gap-2 text-sm font-semibold hover:underline"
                >
                  {j.label}
                  <span className="tabular-nums">{j.count}</span>
                </Link>
                {items.slice(0, 3).map((i) => (
                  <Link
                    key={i.id}
                    to="/manage/committee"
                    search={{ tab: "pipeline", item: i.id }}
                    className="block rounded-lg bg-card p-2 text-xs shadow-sm hover:ring-1 hover:ring-primary"
                  >
                    <span className="block font-medium text-card-foreground">{i.title}</span>
                    <span className="text-muted-foreground">
                      {ITEM_KIND_LABEL[i.kind]} · due {fmt(i.due_at)}
                    </span>
                  </Link>
                ))}
                {items.length > 3 && (
                  <span className="text-xs text-muted-foreground">+{items.length - 3} more</span>
                )}
                {!busy && (
                  <span className="text-xs text-muted-foreground">{stageNote[j.label]}</span>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <ul aria-label="Health" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Waiting for a decision", o.open.length, `${o.ready.length} ready to schedule`, ""],
          [
            "Past the deadline",
            o.late.length,
            o.late.length ? "Needs a decision now" : "All within the deadline",
            o.late.length ? "text-destructive" : "text-success",
          ],
          [
            "Actions overdue",
            o.overdue.length,
            `${o.liveActions.length} actions in total`,
            o.overdue.length ? "text-warning" : "",
          ],
          [
            "Decisions recorded",
            board.decisions.length,
            `${o.unapplied.length} approvals not yet applied`,
            "",
          ],
        ].map(([label, value, hint, tone]) => (
          <li key={label as string} className={card}>
            <span className="text-sm font-medium text-muted-foreground">{label}</span>
            <p className={`mt-1 font-display text-4xl font-semibold tabular-nums ${tone}`}>
              {value}
            </p>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </li>
        ))}
      </ul>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section aria-labelledby="gov-att" className={card}>
          <h2 id="gov-att" className="mb-3 font-display text-lg font-semibold">
            Needs attention
          </h2>
          <AttentionList items={o.attention} />
        </section>
        <RecentDecisions board={board} o={o} />
      </div>
    </div>
  );
}

function RecentDecisions({ board, o }: { board: GovBoard; o: ReturnType<typeof overviewModel> }) {
  return (
    <section aria-labelledby="gov-dec" className={card}>
      <h2 id="gov-dec" className="mb-3 font-display text-lg font-semibold">
        Latest decisions
      </h2>
      {o.recentDecisions.length ? (
        <ul className="space-y-3">
          {o.recentDecisions.map((d) => {
            const item = board.items.find((i) => i.id === d.item_id);
            return (
              <li key={d.id} className="text-sm">
                <span className="font-medium">{item ? item.title : "An item"}</span>
                <span className="block text-muted-foreground">
                  {OUTCOME_LABEL[d.outcome] ?? d.outcome} · {fmt(d.decided_at)} · {d.votes_for} for,{" "}
                  {d.votes_against} against
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No decisions recorded yet. They appear here with their vote and outcome.
        </p>
      )}
      <Link
        to="/manage/committee"
        search={{ tab: "decisions" }}
        className="mt-3 inline-flex min-h-6 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
      >
        See the decision log <ArrowRight className="size-3.5" aria-hidden="true" />
      </Link>
    </section>
  );
}

/* ------------------------------------ Board Room ------------------------------------ */

export function BoardroomOverview({ board }: { board: GovBoard }) {
  const names = useNames(board);
  const o = overviewModel(board, names);
  const m = o.nextMeeting;
  const days = m ? daysUntil(m.scheduled_at, o.now) : null;
  const max = Math.max(1, ...o.journey.map((j) => j.count));
  return (
    <div className="space-y-8">
      <Summary o={o} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <section
          aria-labelledby="br-meet"
          className="overflow-hidden rounded-3xl border border-border bg-card text-card-foreground"
        >
          {m ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-6">
                <div>
                  <span className="text-sm font-semibold text-muted-foreground">
                    Next meeting
                    {days !== null &&
                      (days <= 0 ? " · today" : ` · in ${days} day${days === 1 ? "" : "s"}`)}
                  </span>
                  <h2 id="br-meet" className="mt-1 font-display text-3xl font-bold">
                    {m.title}
                  </h2>
                  <p className="mt-1 flex items-center gap-1.5 text-sm tabular-nums text-muted-foreground">
                    <CalendarDays className="size-4" aria-hidden="true" />
                    {fmt(m.scheduled_at, true)}
                    {m.location && ` · ${m.location}`}
                  </p>
                </div>
                <Link
                  to="/manage/committee"
                  search={{ tab: "meetings", meeting: m.id }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-foreground px-5 font-semibold text-background"
                >
                  Open meeting <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
              <div className="border-b border-border bg-muted/40 px-6 py-4">
                <MeetingSteps stage={m.stage} onDark={false} />
              </div>
              <div className="space-y-3 p-6">
                <h3 className="text-lg font-semibold">Agenda</h3>
                {o.agenda.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    No items on this agenda yet. Add ready items from the pipeline.
                  </p>
                )}
                {o.agenda.map((i, n) => (
                  <AgendaRow key={i.id} n={n + 1} item={i} onAgenda />
                ))}
                {o.notOnAgenda.length > 0 && (
                  <>
                    <h3 className="pt-3 text-sm font-semibold text-muted-foreground">
                      Waiting, not on an agenda
                    </h3>
                    {o.notOnAgenda.slice(0, 4).map((i) => (
                      <AgendaRow key={i.id} item={i} onAgenda={false} />
                    ))}
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="p-6">
              <h2 id="br-meet" className="font-display text-2xl font-bold">
                No meeting planned
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Plan one from the Meetings screen.
              </p>
            </div>
          )}
        </section>

        <aside aria-label="Scoreboard" className="space-y-4">
          <section aria-labelledby="br-score" className="rounded-3xl p-6" style={dark}>
            <h2 id="br-score" className={`text-sm font-semibold ${darkMuted}`}>
              Scoreboard
            </h2>
            <dl className="mt-4 grid grid-cols-2 gap-5">
              {[
                ["waiting for a decision", o.open.length],
                ["past the deadline", o.late.length],
                ["decisions recorded", board.decisions.length],
                ["actions overdue", o.overdue.length],
              ].map(([label, v]) => (
                <div key={label as string}>
                  <dd className="font-display text-4xl font-semibold tabular-nums">{v}</dd>
                  <dt className={`text-sm ${darkMuted}`}>{label}</dt>
                </div>
              ))}
            </dl>
          </section>
          <section aria-labelledby="br-flow" className={card}>
            <h2 id="br-flow" className="font-display text-lg font-semibold">
              Where proposals are
            </h2>
            <ul className="mt-3 space-y-2">
              {o.journey.map((j) => (
                <li key={j.label}>
                  <Link
                    to="/manage/committee"
                    search={{ tab: j.tab as never }}
                    className="grid grid-cols-[6rem_minmax(0,1fr)_2rem] items-center gap-3 rounded-md text-sm hover:bg-muted/60"
                  >
                    <span className={j.count ? "" : "text-muted-foreground"}>{j.label}</span>
                    <span aria-hidden="true" className="h-3 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${(j.count / max) * 100}%` }}
                      />
                    </span>
                    <span className="text-end tabular-nums">{j.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="br-att" className={card}>
            <h2 id="br-att" className="mb-3 font-display text-lg font-semibold">
              Needs attention
            </h2>
            <AttentionList items={o.attention} />
          </section>
        </aside>
      </div>
      <div className="border-t-2 border-foreground pt-6">
        <RecentDecisions board={board} o={o} />
      </div>
    </div>
  );
}

function AgendaRow({
  item,
  n,
  onAgenda,
}: {
  item: GovBoard["items"][number];
  n?: number;
  onAgenda: boolean;
}) {
  return (
    <Link
      to="/manage/committee"
      search={{ tab: "pipeline", item: item.id }}
      className={`grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-2xl p-4 hover:ring-1 hover:ring-primary ${onAgenda ? "border border-border" : "border border-dashed border-border"}`}
    >
      <span
        aria-hidden="true"
        className="font-display text-2xl font-semibold tabular-nums text-muted-foreground"
      >
        {n ? String(n).padStart(2, "0") : "—"}
      </span>
      <span className="min-w-0">
        <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-foreground">
          {ITEM_KIND_LABEL[item.kind]}
        </span>
        <span className="mt-1 block text-lg font-semibold text-card-foreground">{item.title}</span>
        {item.summary && (
          <span className="block truncate text-sm text-muted-foreground">{item.summary}</span>
        )}
        <span className="block text-xs text-muted-foreground">Due {fmt(item.due_at)}</span>
      </span>
    </Link>
  );
}
