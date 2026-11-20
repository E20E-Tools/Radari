import { z } from "zod";
import { AI_LIMITS } from "./limits";

export const assistantMessageSchema = z.discriminatedUnion("role", [
  z.object({ role: z.literal("user"), content: z.string().min(1).max(2000) }),
  z.object({ role: z.literal("assistant"), content: z.string().min(1).max(8000) }),
]);
export const assistantRequestSchema = z.object({
  lang: z.enum(["en", "ar"]).transform(() => "en" as const), // English-only; old tabs may send "ar"
  messages: z
    .array(assistantMessageSchema)
    .min(1)
    .max(AI_LIMITS.maxTurns * 2),
  requestId: z
    .string()
    .min(8)
    .max(80)
    .regex(/^[\w-]+$/),
});
export function prepareAssistantMessages(
  messages: { role: "user" | "assistant"; content: string }[],
) {
  return messages.slice(-AI_LIMITS.maxTurns * 2).map(({ role, content }) => ({
    role,
    content: role === "assistant" ? content.slice(0, 6000) : content,
  }));
}

/** Roll back optimistic feedback for both refused and failed requests. */
export async function submitAnswerRating(
  request: () => Promise<{ ok: boolean }>,
  rollback: () => void,
): Promise<void> {
  try {
    if (!(await request()).ok) rollback();
  } catch {
    rollback();
  }
}
