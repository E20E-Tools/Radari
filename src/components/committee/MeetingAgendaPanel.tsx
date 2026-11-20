import { useI18n, type Tr } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, MessageSquare, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import {
  PROPOSAL_LABELS,
  radarEffectText,
  ringName,
  type AgendaItem,
  type MeetingDetail,
} from "@/lib/committee";
import { applyState, tally } from "@/lib/committee-flow";
import {
  addCommitteeAgendaItem,
  removeCommitteeAgendaItem,
  reorderCommitteeAgenda,
} from "@/lib/committee-agenda.functions";
import { useCommitteeAction } from "./query";
import { AgendaPicker, type AgendaPick } from "./AgendaPicker";
import { ApplyBadge, OutcomeBadge, Panel, StatusBadge } from "./ui";
import { fmtDate } from "./format";

export function AgendaPanel({
  d,
  className,
}: {
  d: MeetingDetail;
  className?: string | undefined;
}) {
  const { tx } = useI18n();
  const add = useServerFn(addCommitteeAgendaItem);
  const remove = useServerFn(removeCommitteeAgendaItem);
  const reorder = useServerFn(reorderCommitteeAgenda);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<AgendaPick[]>([]);
  const [order, setOrder] = useState(() => [...d.agenda].sort((a, b) => a.sort - b.sort));
  useEffect(() => setOrder([...d.agenda].sort((a, b) => a.sort - b.sort)), [d.agenda]);
  const editable = d.meeting.status === "draft" || d.meeting.status === "review";
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = order.findIndex((a) => a.id === e.active.id);
    const to = order.findIndex((a) => a.id === e.over!.id);
    const next = arrayMove(order, from, to);
    setOrder(next);
    void run(
      () => reorder({ data: { meetingId: d.meeting.id, ids: next.map((a) => a.id) } }),
      "Order saved",
    );
  };
  const exclude = d.agenda
    .filter((a) => a.sourceKind !== "new" && a.sourceRef)
    .map((a) => `${a.sourceKind}:${a.sourceRef}`);
  return (
    <Panel
      id="mt-agenda"
      title={tx("Agenda ({length})", { length: d.agenda.length })}
      className={className}
      actions={
        editable && (
          <Button
            size="sm"
            variant={adding ? "secondary" : "outline"}
            onClick={() => setAdding(!adding)}
          >
            <Plus aria-hidden="true" /> {tx("Add items")}
          </Button>
        )
      }
    >
      {confirmationDialog}
      {editable && adding && (
        <div className="mb-4 space-y-3 rounded-lg border border-border p-3">
          <AgendaPicker picked={picked} onChange={setPicked} exclude={exclude} />
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setAdding(false);
                setPicked([]);
              }}
            >
              {tx("Cancel")}
            </Button>
            <Button
              size="sm"
              disabled={!picked.length || busy}
              onClick={async () => {
                const done = await run(
                  async () => {
                    for (const p of picked)
                      await add({
                        data: {
                          meetingId: d.meeting.id,
                          kind: p.kind,
                          ref: p.ref,
                          entry: p.entry,
                          title: p.title,
                        },
                      });
                    return true;
                  },
                  picked.length === 1 ? "Item added" : tx("{n} items added", { n: picked.length }),
                );
                if (done) {
                  setPicked([]);
                  setAdding(false);
                }
              }}
            >
              {tx("Add {v} to agenda", { v: picked.length || "" })}
            </Button>
          </div>
        </div>
      )}
      {order.length ? (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={order.map((a) => a.id)} strategy={verticalListSortingStrategy}>
            <ol className="space-y-2">
              {order.map((a, i) => (
                <AgendaRow
                  key={a.id}
                  item={a}
                  index={i}
                  d={d}
                  sortable={editable}
                  onRemove={
                    d.meeting.status !== "finalized" && !a.appliedAt
                      ? async () => {
                          if (
                            !(await confirm(
                              tx(
                                'Remove "{title}" from the agenda? Its proposal, votes, discussion and decision are deleted with it.',
                                { title: a.title },
                              ),
                              {
                                title: tx("Remove agenda item?"),
                                confirmLabel: tx("Remove"),
                              },
                            ))
                          )
                            return;
                          await run(() => remove({ data: { id: a.id } }), "Item removed");
                        }
                      : undefined
                  }
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      ) : (
        <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          <p className="font-medium text-foreground">{tx("The agenda is empty")}</p>
          <p className="mt-1">
            {tx("Add radar technologies, requests or new technologies to discuss.")}
          </p>
          {editable && (
            <Button className="mt-3" size="sm" onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> {tx("Add items")}
            </Button>
          )}
        </div>
      )}
      {editable && order.length > 1 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {tx("Drag the handle to reorder, or focus it and use Space and the arrow keys.")}
        </p>
      )}
    </Panel>
  );
}

function proposalText(a: AgendaItem, tx: Tr) {
  if (!a.proposal) return tx("No proposal yet");
  if (a.proposal === "move")
    return tx("Move {v} → {v2}", {
      v: ringName(String(a.snapshot["ring"] ?? "")),
      v2: ringName(a.proposalRing),
    });
  if (a.proposal === "add")
    return (
      tx("Add to {ring}", { ring: ringName(a.proposalRing) }) +
      (a.proposalQuadrant ? ` · ${a.proposalQuadrant}` : "")
    );
  return PROPOSAL_LABELS[a.proposal];
}

function AgendaRow({
  item: a,
  index,
  d,
  sortable,
  onRemove,
}: {
  item: AgendaItem;
  index: number;
  d: MeetingDetail;
  sortable: boolean;
  onRemove: (() => void) | undefined;
}) {
  const { tl, tx } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: a.id,
    disabled: !sortable,
  });
  const recused = new Set(d.recusals.filter((r) => r.agendaItemId === a.id).map((r) => r.memberId));
  const t = tally(d.votes.filter((v) => v.agendaItemId === a.id && !recused.has(v.memberId)));
  const circ = d.circulations[a.id];
  const comments = d.commentCounts[a.id] ?? 0;
  const st = applyState(a);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-start gap-2 rounded-lg border border-border bg-background p-3 ${isDragging ? "relative z-10 shadow-lg" : ""}`}
    >
      {sortable ? (
        <button
          type="button"
          className="mt-0.5 cursor-grab rounded p-1 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          aria-label={tx("Reorder {title}", { title: a.title })}
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden="true" className="size-4" />
        </button>
      ) : (
        <span className="mt-0.5 w-6 text-center text-sm text-muted-foreground">{index + 1}.</span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/manage/committee/items/$itemId"
            params={{ itemId: a.id }}
            className="font-medium text-foreground underline-offset-4 hover:underline [overflow-wrap:anywhere]"
          >
            {sortable && <span className="text-muted-foreground">{index + 1}. </span>}
            {tl(a.title)}
          </Link>
          <OutcomeBadge outcome={a.outcome} />
          {a.outcome && st !== "none" && <ApplyBadge state={st} />}
          {circ && !a.outcome && (
            <StatusBadge tone="info">
              {tx("By circulation until {date}", { date: fmtDate(circ.deadline, true) })}
            </StatusBadge>
          )}
          {recused.size > 0 && (
            <StatusBadge tone="neutral">{tx("{n} recused", { n: recused.size })}</StatusBadge>
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {a.outcome ? `${radarEffectText(a)} · ${a.rationale}` : tl(proposalText(a, tx))}
        </p>
        <p className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span>
            {a.sourceKind === "radar"
              ? tx("On the radar")
              : a.sourceKind === "request"
                ? tx("From a request")
                : a.sourceKind === "ai"
                  ? tx("From AI review")
                  : tx("New technology")}
          </span>
          {t.total > 0 && (
            <span>
              {tx("Votes: {for} for · {against} against · {abstain} abstain", {
                for: t.for,
                against: t.against,
                abstain: t.abstain,
              })}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <MessageSquare aria-hidden="true" className="size-3" /> {comments}
            <span className="sr-only">{tx("comments")}</span>
          </span>
        </p>
      </div>
      {onRemove && (
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={tx("Remove {title}", { title: a.title })}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" className="size-4" />
        </Button>
      )}
    </li>
  );
}
