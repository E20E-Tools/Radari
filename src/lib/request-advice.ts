export type RequestAdvice = {
  fit: "fit" | "maybe" | "not_fit";
  quadrant: string;
  ring: "adopt" | "trial" | "assess" | "hold";
  reason: string;
};

/** Facts the AI judges: the draft/request fields plus optional extra product details. */
export type AdviceDraft = {
  kind: "add" | "move";
  name: string;
  quadrant: string;
  ring: string;
  fromRing?: string;
  description?: string;
  opportunities?: string;
  reason?: string;
  extra?: string;
};

export const FIT_LABELS: Record<RequestAdvice["fit"], string> = {
  fit: "Good candidate for the radar",
  maybe: "Possible candidate",
  not_fit: "Not a good fit for the radar",
};

export const EXTRA_MAX = 3000;

/** Whether the AI agrees with the requested placement (for a quick reviewer cue). */
export function agreesWithRequest(
  advice: Pick<RequestAdvice, "quadrant" | "ring">,
  requested: { quadrant?: string; ring?: string },
) {
  return advice.quadrant === requested.quadrant && advice.ring === requested.ring;
}

export function adviceInput(d: AdviceDraft) {
  const s = (v?: string) => String(v ?? "").slice(0, 1500);
  return [
    `Request type: ${d.kind === "add" ? "add new technology" : "change existing technology"}`,
    `Name: ${s(d.name)}`,
    `Requested quadrant: ${s(d.quadrant)}`,
    `Current ring: ${s(d.fromRing) || "-"}`,
    `Requested ring: ${s(d.ring)}`,
    `Description: ${s(d.description)}`,
    `Opportunities: ${s(d.opportunities)}`,
    `Reasons: ${s(d.reason)}`,
    `Extra product details from the requester/reviewer (vendor, use case, licence, alternatives, links): ${String(d.extra ?? "").slice(0, EXTRA_MAX) || "-"}`,
  ].join("\n");
}
