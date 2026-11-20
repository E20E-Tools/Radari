/** One provider call inside a JSON AI request (placement suggestion, request advice). */
export type AiAttempt = { attempt: number; outcome: "ok" | "empty_reply" | "error" };

/** Plain-English line per attempt for the placement attempt log. */
export function describeAttempts(attempts: AiAttempt[]): string[] {
  return attempts.map((a, i) => {
    const retried = a.outcome === "empty_reply" && i < attempts.length - 1;
    const what =
      a.outcome === "ok"
        ? "answer received"
        : a.outcome === "empty_reply"
          ? retried
            ? "empty reply — retried automatically"
            : "empty reply"
          : "AI service error";
    return `Attempt ${a.attempt}: ${what}`;
  });
}
