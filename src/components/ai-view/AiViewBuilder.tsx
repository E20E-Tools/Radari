import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Download, Pin, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/lib/auth";
import { useRadarStore } from "@/lib/radar-store";
import { useAiTool } from "@/components/ai-tools/use-ai-tool";
import {
  aiBuildDashboard,
  aiBuildReport,
  runAiDashboard,
  runAiReport,
  saveAiPanel,
  type BuiltView,
} from "@/lib/ai-view-builder.functions";
import { LIMITS, viewReportTables, type ViewKind } from "@/lib/ai-view-spec";
import {
  VIEW_HANDOFF_EVENT,
  putViewHandoff,
  takeViewHandoff,
  type ViewHandoff,
} from "@/lib/ai-view-handoff";
import { INCOMPLETE_VIEW_TEXT } from "@/lib/ai-view-rows";
import type { TextReportFormat } from "@/lib/report-serialization";
import { ViewBlocks, ViewErrorBoundary } from "./ViewBlocks";

type Format = TextReportFormat | "xlsx" | "docx";
const field =
  "w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const EXAMPLES: Record<ViewKind, string[]> = {
  report: [
    "Hold technologies still used by teams, with their recommended alternative",
    "Technologies whose review date has passed, by quadrant",
    "Ring changes in the last 90 days",
  ],
  dashboard: [
    "How many technologies are in each ring, and which ones are overdue for review",
    "Ring changes per month this year",
    "Technologies per quadrant split by ring",
  ],
};

/**
 * Plain-language report / dashboard builder. One AI call per "Build" press; the reply is a
 * validated spec that the server ran over the caller's own rows. Reports export with the same
 * exporters as the report builder; a dashboard preview can be pinned once it has rendered.
 */
export function AiViewBuilder({ kind, onPinned }: { kind: ViewKind; onPinned?: () => void }) {
  const { user, isAdmin } = useAuth();
  const { settings } = useRadarStore();
  const build = useAiTool<{ prompt: string }, BuiltView>(
    useServerFn(kind === "report" ? aiBuildReport : aiBuildDashboard) as never,
  );
  const rerun = useServerFn(kind === "report" ? runAiReport : runAiDashboard);
  const save = useServerFn(saveAiPanel);
  const [prompt, setPrompt] = useState("");
  const [view, setView] = useState<BuiltView | null>(null);
  const [handoffError, setHandoffError] = useState("");
  const [rendered, setRendered] = useState(false);
  const [failed, setFailed] = useState(false);
  const [title, setTitle] = useState("");
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [format, setFormat] = useState<Format>("xlsx");
  const [exporting, setExporting] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const userId = user?.id ?? "";

  // Archy hand-off: take the spec once, validate it again and re-run it (no new AI call).
  // Also listens while open, because Archy can hand over to the screen already shown.
  useEffect(() => {
    if (!userId) return;
    let live = true;
    // The hand-off being re-run. If this effect is cleaned up before the run answers (the account
    // id briefly changes while the session refreshes, or the screen remounts), it is put back so
    // the next run of the effect opens it instead of dropping the view.
    let pending: ViewHandoff | null = null;
    const consume = () => {
      const h = takeViewHandoff(userId, kind);
      if (!h) return;
      pending = h;
      build.reset();
      setView(null);
      setHandoffError("");
      setPrompt(h.prompt);
      void rerun({ data: { spec: h.spec } })
        .then((r) => {
          if (!live) return;
          pending = null;
          if (r.ok) setView(r.value);
          else setHandoffError(r.error);
        })
        .catch(() => {
          if (!live) return;
          pending = null;
          setHandoffError("The view from Archy could not be opened.");
        });
    };
    consume();
    window.addEventListener(VIEW_HANDOFF_EVENT, consume);
    return () => {
      live = false;
      window.removeEventListener(VIEW_HANDOFF_EVENT, consume);
      if (pending) putViewHandoff(userId, pending);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account and screen
  }, [userId, kind]);

  const shown = build.value ?? view;
  useEffect(() => {
    setRendered(false);
    setFailed(false);
    setStatus("");
    setTitle(shown?.spec.title ?? "");
    if (!shown) return;
    // Two frames after commit: the preview (and its lazy charts' fallbacks) mounted without error.
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setRendered(true)));
    return () => cancelAnimationFrame(id);
  }, [shown]);

  const submit = async () => {
    const text = prompt.trim();
    if (text.length < 3 || build.busy) return;
    setView(null);
    setHandoffError("");
    await build.run({ prompt: text });
  };

  const pin = async () => {
    if (!shown || !rendered || failed || saving) return;
    setSaving(true);
    setStatus("");
    try {
      const r = await save({
        data: { spec: shown.spec, title: title.trim() || shown.spec.title, shared },
      });
      setStatus(r.ok ? "Pinned to your dashboard." : r.error);
      if (r.ok) onPinned?.();
    } catch {
      setStatus("The panel could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  const exportView = async () => {
    if (!shown || exporting) return;
    setExporting(true);
    setStatus("");
    try {
      const tables = viewReportTables(shown.result);
      const name = `ai-report-${new Date().toISOString().slice(0, 10)}`;
      const { exportExcel, exportTextReport, exportWord } = await import("@/lib/report-export");
      if (format === "xlsx") await exportExcel(tables, name);
      else if (format === "docx" && root.current)
        await exportWord(`${settings.title} — ${shown.result.title}`, tables, root.current, name);
      else if (format !== "docx") exportTextReport(tables, format, shown.result.title, name);
    } catch {
      setStatus("The report could not be exported. Please retry.");
    } finally {
      setExporting(false);
    }
  };

  const label =
    kind === "report" ? "Describe the report you need" : "Describe the dashboard view you need";
  const error = build.error || handoffError;
  return (
    <section
      aria-label={kind === "report" ? "Ask AI for a report" : "Ask AI for a dashboard view"}
      className="space-y-4 rounded-xl border border-primary/25 bg-primary/[0.04] p-4"
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          {kind === "report" ? "Ask AI for a report" : "Ask AI for a dashboard view"}
        </h2>
        <p className="text-sm text-muted-foreground">
          {
            "The AI only describes the view; it is built from the radar data you can see. Nothing is saved unless you choose to."
          }
        </p>
      </div>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className="block space-y-1 text-xs font-medium" htmlFor={`ai-view-${kind}`}>
          {label}
        </label>
        <Textarea
          id={`ai-view-${kind}`}
          value={prompt}
          maxLength={LIMITS.prompt}
          rows={2}
          placeholder={EXAMPLES[kind][0]}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void submit();
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={build.busy || prompt.trim().length < 3}>
            {build.busy ? (
              <RefreshCw className="size-4 animate-spin" aria-hidden />
            ) : (
              <Sparkles className="size-4" aria-hidden />
            )}
            {build.busy ? "Building…" : "Build"}
          </Button>
          <span className="text-xs text-muted-foreground">{"Try:"}</span>
          {EXAMPLES[kind].map((ex) => (
            <button
              key={ex}
              type="button"
              className="min-h-6 rounded-full border px-2.5 py-0.5 text-xs hover:border-primary/60"
              onClick={() => setPrompt(ex)}
            >
              {ex}
            </button>
          ))}
        </div>
      </form>
      <div aria-live="polite" className="space-y-2">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {shown?.incomplete && (
          <p role="status" className="rounded-md border border-amber-500/40 p-3 text-sm">
            {INCOMPLETE_VIEW_TEXT}
          </p>
        )}
        {shown && shown.dropped.length > 0 && (
          <div className="rounded-md border border-amber-500/40 p-3 text-sm">
            <p className="font-medium">{"Some parts were left out because they broke a rule:"}</p>
            <ul className="list-disc ps-5">
              {shown.dropped.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {shown && (
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold">{shown.result.title}</h3>
            {shown.result.description && (
              <p className="text-sm text-muted-foreground">{shown.result.description}</p>
            )}
            <p className="text-xs text-muted-foreground">
              {"Preview — check the numbers before you use them."}
            </p>
          </div>
          <div ref={root}>
            <ViewErrorBoundary
              key={shown.spec.title + shown.result.blocks.length}
              onError={() => setFailed(true)}
            >
              <ViewBlocks result={shown.result} spec={shown.spec} />
            </ViewErrorBoundary>
          </div>
          {kind === "report" ? (
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-0 space-y-1 text-xs font-medium">
                {"File format"}
                <select
                  className={field}
                  aria-label="AI report file format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as Format)}
                >
                  {(
                    [
                      ["xlsx", "Excel (.xlsx)"],
                      ["csv", "CSV (.csv)"],
                      ["json", "JSON (.json)"],
                      ["docx", "Word (.docx)"],
                      ["html", "HTML (.html)"],
                      ["md", "Markdown (.md)"],
                      ["txt", "Text (.txt)"],
                    ] as const
                  ).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <Button disabled={exporting || failed} onClick={() => void exportView()}>
                <Download className="size-4" aria-hidden />
                {exporting ? "Preparing…" : "Download report"}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-0 flex-1 space-y-1 text-xs font-medium sm:max-w-sm">
                {"Panel name"}
                <input
                  className={field}
                  value={title}
                  maxLength={LIMITS.title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              {isAdmin && (
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={shared}
                    onChange={(e) => setShared(e.target.checked)}
                  />
                  {"Share with everyone who has a role"}
                </label>
              )}
              <Button disabled={!rendered || failed || saving} onClick={() => void pin()}>
                <Pin className="size-4" aria-hidden />
                {saving ? "Pinning…" : "Pin to my dashboard"}
              </Button>
            </div>
          )}
          {status && (
            <p role="status" className="text-sm">
              {status}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
