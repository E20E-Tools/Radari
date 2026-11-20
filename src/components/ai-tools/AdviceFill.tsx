import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { adviseOnRequest } from "@/lib/request-advice.functions";
import type { RequestAdvice } from "@/lib/request-advice";
import { FeatureGate } from "@/lib/feature-provider";
import { useCategoryLabel } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { AiCard } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

/** Reviewer brief inside "Approve with changes": the AI's placement, applied to the form on request. */
export function AdviceFill({
  requestId,
  onApply,
}: {
  requestId: string;
  onApply: (ring: string, quadrant: string) => void;
}) {
  return (
    <FeatureGate feature="ai_classify">
      <Inner requestId={requestId} onApply={onApply} />
    </FeatureGate>
  );
}

function Inner({
  requestId,
  onApply,
}: {
  requestId: string;
  onApply: (ring: string, quadrant: string) => void;
}) {
  const { t, tx } = useI18n();
  const qLabel = useCategoryLabel();
  const advise = useServerFn(adviseOnRequest);
  const tool = useAiTool<{ id: string }, RequestAdvice>(async ({ data }) => {
    const r = await advise({ data });
    return r.ok ? { ok: true, value: r.advice } : r;
  });
  const v = tool.value;
  return (
    <AiCard
      compact
      title={tx("Reviewer brief")}
      description={tx("The AI's view on fit and placement.")}
      action={tx("Get brief")}
      busy={tool.busy}
      error={tool.error}
      onRun={() => void tool.run({ id: requestId })}
    >
      {v && (
        <>
          <p>
            <span className="font-medium">
              {t(`ring.${v.ring}` as never)} · {qLabel(v.quadrant)}
            </span>{" "}
            — {v.reason}
          </p>
          <Button type="button" size="sm" onClick={() => onApply(v.ring, v.quadrant)}>
            {tx("Use this placement")}
          </Button>
        </>
      )}
    </AiCard>
  );
}
