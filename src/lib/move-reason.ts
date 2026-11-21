/**
 * A ring move request explains itself in three parts, stored together in the request's reason:
 * why now, the evidence, and what changes. Each part needs real content (MIN_PART characters),
 * so reviewers can decide without asking.
 */
export const MOVE_REASON_PARTS = [
  {
    key: "why",
    heading: "Why move it now",
    label: "Why should it move to this ring now?",
    hint: "The problem it solves, what changed since it was placed in its current ring.",
  },
  {
    key: "evidence",
    heading: "Evidence",
    label: "What evidence supports the move?",
    hint: "Trial or pilot results, incidents, usage, cost, vendor support, security review.",
  },
  {
    key: "impact",
    heading: "What changes",
    label: "What changes for teams and systems?",
    hint: "Who must act, migration effort, risks and how they are handled.",
  },
] as const;
export type MoveReasonKey = (typeof MOVE_REASON_PARTS)[number]["key"];
export type MoveReason = Record<MoveReasonKey, string>;
export const MIN_PART = 20;
export const EMPTY_MOVE_REASON: MoveReason = { why: "", evidence: "", impact: "" };

export function composeMoveReason(r: MoveReason): string {
  return MOVE_REASON_PARTS.map((p) => `${p.heading}:\n${r[p.key].trim()}`).join("\n\n");
}

/** Reads a composed reason back into its parts; free text goes to "why". */
export function parseMoveReason(text: string): MoveReason {
  const out: MoveReason = { ...EMPTY_MOVE_REASON };
  const t = text.trim();
  if (!t) return out;
  const marks = MOVE_REASON_PARTS.map((p) => ({ key: p.key, at: t.indexOf(`${p.heading}:\n`) }));
  if (marks.some((m) => m.at < 0)) return { ...out, why: t };
  marks.forEach((m, i) => {
    const heading = MOVE_REASON_PARTS[i]!.heading;
    const end = marks[i + 1]?.at ?? t.length;
    out[m.key] = t.slice(m.at + heading.length + 2, end).trim();
  });
  return out;
}

/** Which parts are too thin (empty list = clear enough). */
export function moveReasonGaps(text: string): MoveReasonKey[] {
  const parts = parseMoveReason(text);
  return MOVE_REASON_PARTS.filter((p) => parts[p.key].trim().length < MIN_PART).map((p) => p.key);
}

export function moveReasonError(text: string): string {
  const gaps = moveReasonGaps(text);
  if (!gaps.length) return "";
  const names = MOVE_REASON_PARTS.filter((p) => gaps.includes(p.key)).map((p) => p.heading);
  return `Explain the move clearly (${MIN_PART}+ characters each): ${names.join(", ")}.`;
}
