/** Plain sentences for rule codes raised by the database, shown instead of the raw code. */
const TEXT: Record<string, string> = {
  adopt_clearance_required:
    "Cybersecurity must clear this technology before it can enter Adopt. Ask a Cybersecurity approver to record a clearance on the technology or the request.",
  cybersecurity_approver_required:
    "Only Admin or an authorized Cybersecurity approver can change Cybersecurity Approval.",
  license_choice_required: "Choose Commercial or Opensource for License.",
  move_reason_too_short:
    "Explain the move clearly: why now, what evidence supports it and what it changes (at least 40 characters).",
};

export function dbErrorText(message: string): string {
  const hit = Object.keys(TEXT).find((code) => message.includes(code));
  return hit ? TEXT[hit]! : message;
}
