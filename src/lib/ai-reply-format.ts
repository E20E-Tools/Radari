// Classifies AI replies that could not be read as a structured draft, so users see why and admins see a precise code.
export type UnparseableCode = "truncated" | "no_json" | "invalid_json" | "empty";

export function unparseableCode(raw: string, finishReason: string): UnparseableCode {
  if (!raw.trim()) return finishReason === "length" ? "truncated" : "empty";
  if (finishReason === "length") return "truncated";
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return "no_json";
  try {
    JSON.parse(m[0]);
    return "invalid_json"; // valid JSON but missing the fields the draft needs
  } catch {
    return "invalid_json";
  }
}

export function unparseableMessage(code: UnparseableCode): string {
  const msg: Record<UnparseableCode, [string, string]> = {
    truncated: [
      "The AI reply was cut off before it finished. Try again, or ask an admin to raise the AI output limit.",
      "The AI reply was cut off before it finished. Try again, or ask an admin to raise the AI output limit.",
    ],
    no_json: [
      "The AI replied in plain text instead of a draft. Please try again.",
      "The AI replied in plain text instead of a draft. Please try again.",
    ],
    invalid_json: [
      "The AI draft was incomplete or badly formatted. Please try again.",
      "The AI draft was incomplete or badly formatted. Please try again.",
    ],
    empty: [
      "The AI returned an empty reply. Please try again.",
      "The AI returned an empty reply. Please try again.",
    ],
  };
  return msg[code][0];
}
