import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AiUsagePolicy } from "@/components/AiUsagePolicy";
import { Textarea } from "@/components/ui/textarea";
import { useRadarStore } from "@/lib/radar-store";
import { useFeature } from "@/lib/feature-provider";
import { adviseOnDraft, adviseOnRequest } from "@/lib/request-advice.functions";
import {
  EXTRA_MAX,
  FIT_LABELS,
  agreesWithRequest,
  type AdviceDraft,
  type RequestAdvice,
} from "@/lib/request-advice";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { useI18n } from "@/lib/i18n";

/**
 * Advisory AI opinion: is this a radar candidate, and where should it go?
 * Works on a saved request (requester/admin review) or an unsaved draft (forms).
 * Never stored and never changes anything — the admin makes the final decision.
 */
export function RequestAiAdvice(
  props:
    | { request: TechnologyRequest; review: boolean; draft?: undefined }
    | { draft: AdviceDraft; request?: undefined; review?: boolean },
) {
  const { categories } = useRadarStore();
  const { t, tx, tl } = useI18n();
  const { allowed } = useFeature("ai_classify");
  const adviseSaved = useServerFn(adviseOnRequest);
  const adviseDraft = useServerFn(adviseOnDraft);
  const [advice, setAdvice] = useState<RequestAdvice | null>(null);
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  const contextKey = JSON.stringify(props.request ? props.request.payload : props.draft);
  useEffect(() => {
    version.current++;
    setAdvice(null);
    setError("");
    setBusy(false);
  }, [contextKey]);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  if (!allowed) return null;
  const requested = props.request ? props.request.payload : props.draft;
  const canRun = props.request ? true : Boolean(props.draft.name.trim());
  const run = async () => {
    if (busy) return;
    const ticket = ++version.current;
    setBusy(true);
    setError("");
    try {
      const requestId = crypto.randomUUID();
      const res = props.request
        ? await adviseSaved({ data: { id: props.request.id, requestId, extra } })
        : await adviseDraft({ data: { requestId, draft: { ...props.draft, extra } } });
      if (ticket !== version.current) return;
      if (res.ok) setAdvice(res.advice);
      else setError(tl(res.error));
    } catch (e) {
      if (ticket === version.current)
        setError(e instanceof Error ? tl(e.message) : tx("AI request failed"));
    } finally {
      if (ticket === version.current) setBusy(false);
    }
  };
  const cat = advice && categories.find((c) => c.id === advice.quadrant);
  const agrees = advice && agreesWithRequest(advice, requested);
  return (
    <section className="rounded-md border border-border bg-muted/40 p-3" aria-live="polite">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="size-4 text-primary" />
        {(props.request?.kind ?? props.draft?.kind) === "move"
          ? tx("Ask AI about this ring move")
          : tx("Ask AI: is this a radar candidate?")}
      </h3>
      <label className="mt-2 block text-xs font-medium text-muted-foreground">
        {tx("Extra product details (optional): vendor, use case, licence, alternatives, links")}
        <Textarea
          value={extra}
          maxLength={EXTRA_MAX}
          onChange={(e) => setExtra(e.target.value)}
          className="mt-1 min-h-16 text-sm"
          placeholder={tx(
            "e.g. Open-source (Apache 2.0), backed by CNCF; replaces our in-house scheduler; used by teams X and Y",
          )}
        />
      </label>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <AiUsagePolicy />
        <Button type="button" size="sm" variant="outline" disabled={busy || !canRun} onClick={run}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {advice ? tx("Ask again") : tx("Get AI opinion")}
        </Button>
      </div>
      {advice && (
        <div className="mt-3 space-y-2 text-sm">
          <p
            className={
              advice.fit === "not_fit"
                ? "font-medium text-destructive"
                : advice.fit === "fit"
                  ? "font-medium text-ring-adopt"
                  : "font-medium text-ring-assess"
            }
          >
            {tl(FIT_LABELS[advice.fit])}
          </p>
          <p>
            {tx("Suggested placement:")} <strong>{cat ? (cat.name ?? "") : advice.quadrant}</strong>
            {" · "}
            <strong>{t(`ring.${advice.ring}` as never)}</strong>
            <span className="text-muted-foreground">
              {" — "}
              {agrees
                ? tx("matches the requested placement")
                : tx("differs from the requested placement")}
            </span>
          </p>
          <p className="whitespace-pre-wrap break-words">{advice.reason}</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setAdvice(null)}>
            {tx("Ignore advice")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {tx(
          "Optional advice — not a live web search. You can ignore it; your decision and permissions stay unchanged.",
        )}
      </p>
    </section>
  );
}
