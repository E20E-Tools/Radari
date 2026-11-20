import { useServerFn } from "@tanstack/react-start";
import { aiFollowDigest } from "@/lib/ai-tools.functions";
import type { FollowDigest } from "@/lib/ai-tools";
import { FeatureGate } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { AiCard } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

/** On demand (never scheduled, never emailed): what changed in the technologies I follow. */
export function FollowDigestCard({ ids }: { ids: string[] }) {
  if (!ids.length) return null;
  return (
    <FeatureGate feature="ai_insights">
      <Inner ids={ids} />
    </FeatureGate>
  );
}

function Inner({ ids }: { ids: string[] }) {
  const { tx } = useI18n();
  const tool = useAiTool<{ ids: string[] }, FollowDigest>(useServerFn(aiFollowDigest) as never);
  const v = tool.value;
  return (
    <AiCard
      title={tx("What's new for me")}
      description={tx("A short summary of recent changes and upcoming reviews in what you follow.")}
      action={tx("Summarise")}
      busy={tool.busy}
      error={tool.error}
      onRun={() => void tool.run({ ids: ids.slice(0, 100) })}
    >
      {v && (
        <>
          <p>{v.summary}</p>
          {v.items.length > 0 && (
            <ul className="space-y-1">
              {v.items.map((i) => (
                <li key={i.name}>
                  <span className="font-medium">{i.name}:</span> {i.note}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </AiCard>
  );
}
