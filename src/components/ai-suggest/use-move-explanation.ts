import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { aiExplainMove } from "@/lib/ai-tools.functions";
import type { MoveExplanation } from "@/lib/ai-tools";
import type { RingReview } from "@/lib/ai-insights";

/** On-demand AI explanation of one recommended move, shared by the card and the approve dialog. */
export function useMoveExplanation(r: RingReview) {
  const explain = useServerFn(aiExplainMove);
  return useQuery({
    queryKey: ["ai-explain-move", r.ref, r.suggested, r.reason],
    queryFn: async (): Promise<MoveExplanation> => {
      const res = await explain({
        data: {
          requestId: `ai-${crypto.randomUUID()}`,
          itemId: r.ref,
          toRing: r.suggested,
          aiReason: r.reason.slice(0, 1000),
          source: r.source.slice(0, 300),
        },
      });
      if (!res.ok) throw new Error(res.error || "The AI could not answer. Try again.");
      return res.value;
    },
    enabled: false,
    staleTime: Infinity,
    retry: false,
  });
}
