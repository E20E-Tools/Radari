import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { useFeature } from "@/lib/feature-provider";
import { aiMoveReason } from "@/lib/ai-tools.functions";
import {
  MIN_PART,
  MOVE_REASON_PARTS,
  composeMoveReason,
  parseMoveReason,
  type MoveReason,
} from "@/lib/move-reason";
import type { RingId } from "@/lib/radar-types";
import { useAiTool } from "@/components/ai-tools/use-ai-tool";
import { fieldClass } from "./request-ui";

/**
 * The reason for a ring move, in three guided parts (why now, evidence, what changes).
 * "Help me write this" asks the AI for a draft the person edits; nothing is sent by itself.
 */
export function MoveReasonFields({
  value,
  onChange,
  itemId,
  toRing,
  error,
}: {
  value: string;
  onChange: (text: string) => void;
  itemId: string;
  toRing: RingId | "";
  error?: string | undefined;
}) {
  const { tx, tl } = useI18n();
  const parts = parseMoveReason(value);
  const set = (k: keyof MoveReason, v: string) => onChange(composeMoveReason({ ...parts, [k]: v }));
  const ai = useAiTool(useServerFn(aiMoveReason));
  const aiOn = useFeature("ai_classify").allowed;
  const [questions, setQuestions] = useState<string[]>([]);
  const help = async () => {
    const notes = MOVE_REASON_PARTS.map((p) => parts[p.key])
      .filter(Boolean)
      .join("\n");
    const r = await ai.run({ itemId, toRing: (toRing || "trial") as RingId, notes });
    if (!r) return;
    onChange(
      composeMoveReason({
        why: parts.why.trim().length >= MIN_PART ? parts.why : r.why,
        evidence: parts.evidence.trim().length >= MIN_PART ? parts.evidence : r.evidence,
        impact: parts.impact.trim().length >= MIN_PART ? parts.impact : r.impact,
      }),
    );
    setQuestions(r.questions);
  };
  return (
    <fieldset className="space-y-3 rounded-xl border border-border p-3" id="f-reason" tabIndex={-1}>
      <legend className="px-1 text-sm font-medium">{tx("Reasons for the move")}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {tx("Reviewers decide from these three answers. Write at least {n} characters each.", {
            n: MIN_PART,
          })}
        </p>
        {aiOn && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={ai.busy || !itemId || !toRing}
            onClick={() => void help()}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {ai.busy ? tx("Writing…") : tx("Help me write this")}
          </Button>
        )}
      </div>
      {ai.error && <p className="text-xs text-destructive">{tl(ai.error)}</p>}
      {MOVE_REASON_PARTS.map((p) => {
        const len = parts[p.key].trim().length;
        return (
          <label key={p.key} className="block text-sm font-medium">
            {tx(p.label as never)}
            <span className="block text-xs font-normal text-muted-foreground">
              {tx(p.hint as never)}
            </span>
            <textarea
              className={`${fieldClass} min-h-20`}
              maxLength={1500}
              value={parts[p.key]}
              onChange={(e) => set(p.key, e.target.value)}
              aria-invalid={!!error && len < MIN_PART}
            />
            <span
              className={`text-xs font-normal ${len >= MIN_PART ? "text-muted-foreground" : "text-destructive"}`}
            >
              {len >= MIN_PART ? "✓" : tx("{n} more characters", { n: MIN_PART - len })}
            </span>
          </label>
        );
      })}
      {questions.length > 0 && (
        <div className="rounded-lg bg-muted/50 p-3 text-xs">
          <p className="font-medium text-foreground">
            {tx("Answer these to make the case stronger:")}
          </p>
          <ul className="mt-1 list-disc ps-4 text-muted-foreground">
            {questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
          <p className="mt-1 text-muted-foreground">
            {tx("Replace anything in [square brackets] with real facts before sending.")}
          </p>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{tl(error)}</p>}
    </fieldset>
  );
}
