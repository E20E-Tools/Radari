import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GovBoard } from "@/lib/gov.functions";
import {
  ITEM_KIND_LABEL,
  PIPELINE_COLUMNS,
  daysUntil,
  dueState,
  latestDecisionByItem,
  requirementsProgress,
  type GovItem,
} from "@/lib/gov";
import { ItemDialog } from "./ItemDialog";
import { ItemSheet } from "./ItemSheet";
import { OutcomeBadge, Progress, fieldClass, useNames } from "./ui";

/** Kanban of every item by stage; one click opens the item with its next step. */
export function PipelineTab({ board, itemId }: { board: GovBoard; itemId: string | undefined }) {
  const navigate = useNavigate();
  const names = useNames(board);
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");
  const [showWithdrawn, setShowWithdrawn] = useState(false);
  const latest = useMemo(() => latestDecisionByItem(board.decisions), [board.decisions]);
  const match = (i: GovItem) =>
    !q.trim() ||
    `GOV-${i.ref} ${i.title} ${names.tech(i.technology_id) ?? ""}`
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const open = (id: string | undefined) =>
    void navigate({
      to: "/manage/committee",
      search: id ? { tab: "pipeline", item: id } : { tab: "pipeline" },
    });
  const selected = itemId ? board.items.find((i) => i.id === itemId) : undefined;
  const withdrawn = board.items.filter((i) => i.status === "withdrawn" && match(i));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            aria-label="Search items"
            placeholder="Search items"
            className={`${fieldClass} mt-0 pl-8`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <Link to="/requests" search={{ item: "", tab: "review" }} className="text-sm underline">
            Send a request from Requests
          </Link>
          {board.access.manager && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" /> New item
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-5">
        {PIPELINE_COLUMNS.map((col) => {
          const list = board.items
            .filter((i) => i.status === col.status && match(i))
            .sort((a, b) =>
              col.status === "decided"
                ? (b.decided_at ?? "").localeCompare(a.decided_at ?? "")
                : a.due_at.localeCompare(b.due_at),
            );
          const shown = col.status === "decided" ? list.slice(0, 12) : list;
          return (
            <section
              key={col.status}
              aria-label={col.label}
              className="flex min-w-0 flex-col rounded-xl bg-muted/40 p-2"
            >
              <header className="px-1 pb-2">
                <h2 className="flex items-center justify-between text-sm font-semibold">
                  {col.label}
                  <span className="rounded-full bg-background px-2 text-xs tabular-nums">
                    {list.length}
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground">{col.hint}</p>
              </header>
              <ul className="space-y-2">
                {shown.map((i) => {
                  const due = dueState(i);
                  const req = requirementsProgress(i.requirements);
                  const d = latest.get(i.id);
                  return (
                    <li key={i.id}>
                      <button
                        type="button"
                        onClick={() => open(i.id)}
                        className="w-full rounded-lg border border-border bg-card p-3 text-left text-sm shadow-sm hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="block text-xs text-muted-foreground">
                          GOV-{i.ref} · {ITEM_KIND_LABEL[i.kind]}
                        </span>
                        <span className="mt-0.5 block font-medium">{i.title}</span>
                        {i.technology_id && (
                          <span className="block text-xs text-muted-foreground">
                            {names.tech(i.technology_id)}
                            {i.proposed_ring ? ` → ${i.proposed_ring}` : ""}
                          </span>
                        )}
                        {col.status === "decided" && d ? (
                          <span className="mt-2 block">
                            <OutcomeBadge outcome={d.outcome} />
                          </span>
                        ) : (
                          <>
                            {(col.status === "submitted" || col.status === "in_review") && (
                              <span className="mt-2 block">
                                <span className="mb-1 block text-xs text-muted-foreground">
                                  Requirements {req.done}/{req.total}
                                </span>
                                <Progress value={req.pct} label={`Requirements for GOV-${i.ref}`} />
                              </span>
                            )}
                            <span
                              className={`mt-2 block text-xs ${
                                due === "late"
                                  ? "font-medium text-destructive"
                                  : due === "soon"
                                    ? "text-amber-700 dark:text-amber-300"
                                    : "text-muted-foreground"
                              }`}
                            >
                              {due === "late"
                                ? `${-daysUntil(i.due_at)} days late`
                                : `${daysUntil(i.due_at)} days left`}
                              {i.fast_track ? " · fast track" : ""}
                            </span>
                          </>
                        )}
                      </button>
                    </li>
                  );
                })}
                {!shown.length && (
                  <li className="px-1 py-4 text-center text-xs text-muted-foreground">
                    Nothing here
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>

      {withdrawn.length > 0 && (
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowWithdrawn((v) => !v)}
            aria-expanded={showWithdrawn}
          >
            {showWithdrawn ? "Hide" : "Show"} {withdrawn.length} withdrawn
          </Button>
          {showWithdrawn && (
            <ul className="mt-2 space-y-1 text-sm">
              {withdrawn.map((i) => (
                <li key={i.id}>
                  <button type="button" className="underline" onClick={() => open(i.id)}>
                    GOV-{i.ref} {i.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <ItemDialog
        board={board}
        item={null}
        open={creating}
        onOpenChange={setCreating}
        onSaved={(id) => open(id)}
      />
      {selected && <ItemSheet board={board} item={selected} onClose={() => open(undefined)} />}
    </div>
  );
}
