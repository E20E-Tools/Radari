import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n, type UiText } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { requestTechInsight } from "@/lib/ai-insights.functions";
import { AI_KNOWLEDGE_NOTE, type Insight } from "@/lib/ai-insights";
import { RING_COLOR_VAR, type RadarItem } from "@/lib/radar-types";

const MATURITY_LABEL: Record<string, UiText> = {
  emerging: "Emerging",
  growing: "Growing",
  mature: "Mature",
  declining: "Declining",
};

/** "Ask the AI" box in the technology details: overview, market, outlook, maturity and a suggested ring. Read-only. */
export function AiInsightPanel({ item }: { item: RadarItem }) {
  const { t, tx, tl } = useI18n();
  const { user } = useAuth();
  const run = useServerFn(requestTechInsight);
  const [state, setState] = useState<{ for: string; insight?: Insight; error?: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const shown = state?.for === `${item.id}:${"en"}` ? state : null;

  const ask = async () => {
    setBusy(true);
    try {
      const r = await run({
        data: { itemId: item.id, lang: "en", requestId: `insight-${crypto.randomUUID()}` },
      });
      setState(
        r.ok
          ? { for: `${item.id}:${"en"}`, insight: r.insight }
          : { for: `${item.id}:${"en"}`, error: r.error },
      );
    } catch {
      setState({
        for: `${item.id}:${"en"}`,
        error: tx("Something went wrong."),
      });
    } finally {
      setBusy(false);
    }
  };

  const ins = shown?.insight;
  return (
    <section className="mt-6 rounded-lg border border-border bg-muted/30 p-4" aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden />
          {tx("AI assistant insight")}
        </h3>
        {user && (
          <Button size="sm" variant="outline" onClick={ask} disabled={busy}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {ins ? tx("Refresh") : tx("Ask the assistant")}
          </Button>
        )}
      </div>
      {!user && (
        <p className="mt-2 text-xs text-muted-foreground">
          {tx("Sign in to ask the assistant about this technology.")}
        </p>
      )}
      {user && !shown && !busy && (
        <p className="mt-2 text-xs text-muted-foreground">
          {tx(
            "Get an overview, current market position, future outlook, maturity level and a suggested ring.",
          )}
        </p>
      )}
      {shown?.error && <p className="mt-3 text-sm text-destructive">{tl(shown.error)}</p>}
      {ins && (
        <div className="mt-3 space-y-3 text-sm text-foreground">
          <p>{ins.overview}</p>
          {ins.benefit && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">{tx("Benefits")}</h4>
              <p>{ins.benefit}</p>
            </div>
          )}
          {ins.radarSuitability && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">
                {tx("Radar suitability")}
              </h4>
              <p>{ins.radarSuitability}</p>
            </div>
          )}
          {ins.applications.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">
                {tx("Applications & improvements")}
              </h4>
              <ul className="ms-4 list-disc">
                {ins.applications.map((value, index) => (
                  <li key={index}>{value}</li>
                ))}
              </ul>
            </div>
          )}
          {ins.market && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">{tx("Market today")}</h4>
              <p>{ins.market}</p>
            </div>
          )}
          {ins.future && (
            <div>
              <h4 className="text-xs font-semibold text-muted-foreground">
                {tx("Future outlook")}
              </h4>
              <p>{ins.future}</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2 text-xs">
            {ins.maturity && (
              <span className="rounded-full border border-border px-2.5 py-1">
                {tx("Maturity")}:{" "}
                {MATURITY_LABEL[ins.maturity] ? tx(MATURITY_LABEL[ins.maturity]!) : ins.maturity}
              </span>
            )}
            {ins.suggestedRing && (
              <span
                className="rounded-full px-2.5 py-1 font-semibold"
                style={{
                  backgroundColor: `color-mix(in oklab, ${RING_COLOR_VAR[ins.suggestedRing]} 20%, transparent)`,
                  color: RING_COLOR_VAR[ins.suggestedRing],
                }}
              >
                {tx("Suggested ring")}: {t(`ring.${ins.suggestedRing}` as never)}
                {ins.suggestedRing === item.ring ? ` ${tx("(same as now)")}` : ""}
              </span>
            )}
            <span className="rounded-full border border-border px-2.5 py-1">
              {tx("Confidence")}: {Math.round(ins.confidence * 100)}%
            </span>
          </div>
          {ins.ringReason && <p className="text-muted-foreground">{ins.ringReason}</p>}
          <p className="text-xs text-muted-foreground">{AI_KNOWLEDGE_NOTE["en"]}</p>
        </div>
      )}
    </section>
  );
}
