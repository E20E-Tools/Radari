import { useServerFn } from "@tanstack/react-start";
import { govAiImpact } from "@/lib/gov.functions";
import type { ImpactAnalysis } from "@/lib/ai-tools";
import { FeatureGate } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { AiCard, BulletList } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

/** Committee runners: which technologies and teams a decision on this item affects, before the vote. */
export function ImpactAnalysisCard({ itemId }: { itemId: string }) {
  return (
    <FeatureGate feature="ai">
      <Inner itemId={itemId} />
    </FeatureGate>
  );
}

function Inner({ itemId }: { itemId: string }) {
  const { tx } = useI18n();
  const tool = useAiTool<{ id: string }, ImpactAnalysis>(useServerFn(govAiImpact) as never);
  const v = tool.value;
  return (
    <AiCard
      compact
      title={tx("Impact analysis")}
      description={tx("Technologies and teams affected, and the main risks.")}
      action={tx("Analyse")}
      busy={tool.busy}
      error={tool.error}
      onRun={() => void tool.run({ id: itemId })}
    >
      {v && (
        <>
          <p>{v.summary}</p>
          {v.affected.length > 0 && (
            <>
              <p className="font-medium">{tx("Affected")}</p>
              <BulletList items={v.affected.map((a) => `${a.name}: ${a.how}`)} />
            </>
          )}
          {v.risks.length > 0 && (
            <>
              <p className="font-medium">{tx("Risks")}</p>
              <BulletList items={v.risks} />
            </>
          )}
          <p>
            <span className="font-medium">{tx("Recommendation:")}</span> {v.recommendation}
          </p>
        </>
      )}
    </AiCard>
  );
}
