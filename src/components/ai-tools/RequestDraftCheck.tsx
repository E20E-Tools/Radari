import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, CircleAlert } from "lucide-react";
import { checkRequestDraft } from "@/lib/ai-tools.functions";
import type { DraftCheck } from "@/lib/ai-tools";
import { FeatureGate } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { AiCard, BulletList } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

export type DraftInput = {
  kind: "add" | "move" | "edit" | "remove";
  name: string;
  quadrant: string;
  ring: string;
  description: string;
  opportunities: string;
  reason: string;
  changes: string;
};

/**
 * Checks a request with AI before it is sent (requester) or before it is returned (reviewer):
 * what a reviewer will miss, tips, and overlapping technologies. `onMissing` lets a reviewer
 * take the missing list straight into the return form.
 */
export function RequestDraftCheck({
  draft,
  onMissing,
  compact,
}: {
  draft: DraftInput;
  onMissing?: (items: string[]) => void;
  compact?: boolean;
}) {
  return (
    <FeatureGate feature="ai_classify">
      <Inner draft={draft} onMissing={onMissing} compact={compact} />
    </FeatureGate>
  );
}

function Inner({
  draft,
  onMissing,
  compact,
}: {
  draft: DraftInput;
  onMissing?: ((items: string[]) => void) | undefined;
  compact?: boolean | undefined;
}) {
  const { tx } = useI18n();
  const tool = useAiTool<{ draft: DraftInput }, DraftCheck>(useServerFn(checkRequestDraft));
  const v = tool.value;
  return (
    <AiCard
      compact={!!compact}
      title={onMissing ? tx("Suggest what is missing") : tx("Check with AI before sending")}
      description={
        onMissing
          ? tx("Fills the list below with what a reviewer would ask for.")
          : tx("Finds what a reviewer will ask for, so your request is not sent back.")
      }
      action={tx("Check")}
      busy={tool.busy}
      error={tool.error}
      onRun={async () => {
        const r = await tool.run({ draft: { ...draft, name: draft.name || "Technology" } });
        if (r && onMissing) onMissing(r.missing);
      }}
    >
      {v && !onMissing && (
        <>
          <p className="flex items-center gap-2 font-medium">
            {v.ready ? (
              <CheckCircle2 className="size-4 text-success" aria-hidden />
            ) : (
              <CircleAlert className="size-4 text-warning" aria-hidden />
            )}
            {v.ready
              ? tx("Looks complete — a reviewer should be able to decide.")
              : tx("A reviewer will probably ask for:")}
          </p>
          {!v.ready && <BulletList items={v.missing} />}
          {v.tips.length > 0 && (
            <>
              <p className="font-medium">{tx("Tips")}</p>
              <BulletList items={v.tips} />
            </>
          )}
          {v.similar.length > 0 && (
            <p>
              <span className="font-medium">{tx("Already on the radar and similar:")}</span>{" "}
              {v.similar.join(", ")}
            </p>
          )}
        </>
      )}
    </AiCard>
  );
}
