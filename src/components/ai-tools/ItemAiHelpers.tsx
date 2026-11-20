import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { aiItemAssist } from "@/lib/ai-tools.functions";
import { GAP_FIELDS, type GapDrafts, type GapField, type ReviewNote } from "@/lib/ai-tools";
import type { RadarItem } from "@/lib/radar-types";
import { useAuth } from "@/lib/auth";
import { FeatureGate } from "@/lib/feature-provider";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { AiCard, BulletList } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

const LABEL: Record<GapField, string> = {
  description: "Description",
  rationale: "Rationale",
  whenToUse: "When to use",
  whenNotToUse: "When not to use",
  recommendedAlternative: "Recommended alternative",
};

/** Editors: draft the empty guidance fields, or prepare a review note. Saving goes through the normal edit path. */
export function ItemAiHelpers({ item }: { item: RadarItem }) {
  const { canEdit } = useAuth();
  if (!canEdit) return null;
  return (
    <FeatureGate feature="ai_insights">
      <div className="grid gap-3 md:grid-cols-2">
        <GapDraftsCard item={item} />
        <ReviewNoteCard item={item} />
      </div>
    </FeatureGate>
  );
}

function GapDraftsCard({ item }: { item: RadarItem }) {
  const { tx, tl } = useI18n();
  const { upsert } = useRadarStore();
  const assist = useServerFn(aiItemAssist);
  const tool = useAiTool<{ itemId: string; mode: "gaps" }, GapDrafts>(assist as never);
  const empty = GAP_FIELDS.filter((f) => !String(item[f] ?? "").trim());
  const [picked, setPicked] = useState<Partial<Record<GapField, string>>>({});
  const [saving, setSaving] = useState(false);
  const drafts = tool.value ? empty.filter((f) => (tool.value?.[f] ?? "").trim()) : [];
  if (!empty.length) return null;
  return (
    <AiCard
      title={tx("Draft missing guidance")}
      description={tx("{n} empty fields: {list}", {
        n: empty.length,
        list: empty.map((f) => tl(LABEL[f])).join(", "),
      })}
      action={tx("Draft")}
      busy={tool.busy}
      error={tool.error}
      onRun={async () => {
        const v = await tool.run({ itemId: item.id, mode: "gaps" });
        if (v)
          setPicked(
            Object.fromEntries(empty.filter((f) => v[f]?.trim()).map((f) => [f, v[f]!.trim()])),
          );
      }}
    >
      {tool.value &&
        (drafts.length === 0 ? (
          <p className="text-muted-foreground">{tx("The AI had nothing useful to add.")}</p>
        ) : (
          <>
            {drafts.map((f) => (
              <label key={f} className="block">
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={f in picked}
                    onChange={(e) =>
                      setPicked((p) => {
                        const n = { ...p };
                        if (e.target.checked) n[f] = tool.value?.[f]?.trim() ?? "";
                        else delete n[f];
                        return n;
                      })
                    }
                  />
                  {tl(LABEL[f])}
                </span>
                <textarea
                  className="mt-1 min-h-16 w-full rounded-lg border border-input bg-background p-2 text-sm"
                  value={picked[f] ?? tool.value?.[f] ?? ""}
                  disabled={!(f in picked)}
                  onChange={(e) => setPicked((p) => ({ ...p, [f]: e.target.value }))}
                />
              </label>
            ))}
            <Button
              type="button"
              size="sm"
              disabled={saving || !Object.values(picked).some((v) => v?.trim())}
              onClick={async () => {
                setSaving(true);
                const ok = await upsert(
                  {
                    ...item,
                    ...Object.fromEntries(Object.entries(picked).filter(([, v]) => v?.trim())),
                  },
                  {
                    reason: "Guidance drafted with AI and reviewed by an editor",
                    source: "detail",
                  },
                );
                setSaving(false);
                if (ok) {
                  toast.success(tx("Saved to {name}.", { name: item.name }));
                  tool.reset();
                  setPicked({});
                }
              }}
            >
              {saving ? tx("Saving…") : tx("Save selected")}
            </Button>
          </>
        ))}
    </AiCard>
  );
}

function ReviewNoteCard({ item }: { item: RadarItem }) {
  const { t, tx } = useI18n();
  const assist = useServerFn(aiItemAssist);
  const tool = useAiTool<{ itemId: string; mode: "review" }, ReviewNote>(assist as never);
  const v = tool.value;
  return (
    <AiCard
      title={tx("Prepare a review note")}
      description={
        item.nextReviewDate
          ? tx("Next review {date}.", { date: item.nextReviewDate })
          : tx("No review date set.")
      }
      action={tx("Prepare")}
      busy={tool.busy}
      error={tool.error}
      onRun={() => void tool.run({ itemId: item.id, mode: "review" })}
    >
      {v && (
        <>
          <p className="font-medium">
            {v.recommendation === "keep"
              ? tx("Keep in {ring}", { ring: t(`ring.${v.ring}` as never) })
              : tx("Consider moving to {ring}", { ring: t(`ring.${v.ring}` as never) })}
          </p>
          <p>{v.summary}</p>
          {v.checks.length > 0 && (
            <>
              <p className="font-medium">{tx("Check before deciding")}</p>
              <BulletList items={v.checks} />
            </>
          )}
        </>
      )}
    </AiCard>
  );
}
