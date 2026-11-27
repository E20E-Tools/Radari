import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pin, PinOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useAuth } from "@/lib/auth";
import {
  deleteAiPanel,
  listAiPanels,
  setAiPanelPinned,
  type SavedPanel,
} from "@/lib/ai-view-builder.functions";
import { INCOMPLETE_VIEW_TEXT } from "@/lib/ai-view-rows";
import { ViewBlocks, ViewErrorBoundary } from "./ViewBlocks";
import { AiViewBuilder } from "./AiViewBuilder";

/**
 * Dashboard section for the AI dashboard builder: the builder itself, the person's pinned panels
 * (plus panels an admin shared) and saved-but-unpinned panels. Panels store only the spec; each
 * load re-validates and re-runs it over the person's own rows. No AI call happens here.
 */
export function AiDashboardPanels() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const list = useServerFn(listAiPanels);
  const setPinned = useServerFn(setAiPanelPinned);
  const remove = useServerFn(deleteAiPanel);
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [message, setMessage] = useState("");
  const key = ["ai-dashboard-panels", user?.id ?? ""];
  const q = useQuery({ queryKey: key, queryFn: () => list(), enabled: !!user, staleTime: 60_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const toggle = async (p: SavedPanel, pinned: boolean) => {
    setMessage("");
    const r = await setPinned({ data: { id: p.id, pinned } }).catch(() => ({
      ok: false as const,
      error: "The panel could not be changed.",
    }));
    setMessage(r.ok ? (pinned ? `“${p.title}” is pinned.` : `“${p.title}” is unpinned.`) : r.error);
    await refresh();
  };
  const drop = async (p: SavedPanel) => {
    if (!(await confirm(`Delete the panel “${p.title}”?`, { confirmLabel: "Delete panel" })))
      return;
    const r = await remove({ data: { id: p.id } }).catch(() => ({
      ok: false as const,
      error: "The panel could not be deleted.",
    }));
    setMessage(r.ok ? `“${p.title}” was deleted.` : r.error);
    await refresh();
  };

  const panels = q.data ?? [];
  const pinned = panels.filter((p) => p.pinned);
  // Unpinned panels this person can pin again: their own, and shared ones they unpinned for themself.
  const saved = panels.filter((p) => !p.pinned && p.canPin);
  return (
    <section aria-labelledby="ai-panels-heading" className="space-y-4">
      {confirmationDialog}
      <h2 id="ai-panels-heading" className="text-lg font-semibold">
        {"Your AI panels"}
      </h2>
      <AiViewBuilder kind="dashboard" onPinned={() => void refresh()} />
      <p role="status" className="text-sm empty:hidden">
        {message}
      </p>
      {q.isError && (
        <p role="alert" className="text-sm text-destructive">
          {"Saved panels could not be loaded."}
        </p>
      )}
      {q.isSuccess && pinned.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {"No pinned panels yet. Build a view above and pin it when it looks right."}
        </p>
      )}
      <div className="grid gap-4">
        {pinned.map((p) => (
          <article key={p.id} aria-label={p.title} className="space-y-2 rounded-xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {p.title}
                {p.shared && (
                  <span className="ms-2 rounded-full border px-2 py-0.5 text-xs font-normal">
                    {"Shared"}
                  </span>
                )}
              </h3>
              {(p.canPin || p.mine) && (
                <div className="flex gap-2">
                  {p.canPin && (
                    <Button variant="outline" size="sm" onClick={() => void toggle(p, false)}>
                      <PinOff className="size-4" aria-hidden />
                      {"Unpin"}
                      <span className="sr-only">{` ${p.title}`}</span>
                    </Button>
                  )}
                  {p.mine && (
                    <Button variant="outline" size="sm" onClick={() => void drop(p)}>
                      <Trash2 className="size-4" aria-hidden />
                      {"Delete"}
                      <span className="sr-only">{` ${p.title}`}</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
            {p.view ? (
              <>
                {p.view.incomplete && (
                  <p role="status" className="text-sm text-amber-700 dark:text-amber-400">
                    {INCOMPLETE_VIEW_TEXT}
                  </p>
                )}
                <ViewErrorBoundary>
                  <ViewBlocks result={p.view.result} spec={p.view.spec} />
                </ViewErrorBoundary>
              </>
            ) : (
              <p role="alert" className="text-sm text-destructive">
                {p.error}
              </p>
            )}
          </article>
        ))}
      </div>
      {saved.length > 0 && (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            {`Saved, not pinned (${saved.length})`}
          </summary>
          <ul className="mt-2 divide-y">
            {saved.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm">{p.title}</span>
                <span className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => void toggle(p, true)}>
                    <Pin className="size-4" aria-hidden />
                    {"Pin"}
                    <span className="sr-only">{` ${p.title}`}</span>
                  </Button>
                  {p.mine && (
                    <Button variant="outline" size="sm" onClick={() => void drop(p)}>
                      <Trash2 className="size-4" aria-hidden />
                      {"Delete"}
                      <span className="sr-only">{` ${p.title}`}</span>
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
