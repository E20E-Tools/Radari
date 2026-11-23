import type { RadarItem } from "@/lib/radar-types";

export interface ReadinessStep {
  key: "owner" | "security" | "guidance" | "docs";
  label: string;
  done: boolean;
}

/**
 * What a reader can check from the record itself before trusting a technology: an owner, an
 * approved security status, written guidance and documentation. Never claims more than the record says.
 */
export function readinessSteps(
  item: Pick<
    RadarItem,
    "techChampion" | "securityStatus" | "whenToUse" | "whenNotToUse" | "documentationUrl"
  >,
): ReadinessStep[] {
  const has = (v: string | undefined) => !!(v ?? "").trim();
  return [
    { key: "owner", label: "Owner recorded", done: has(item.techChampion) },
    {
      key: "security",
      label: "Security approved",
      done: (item.securityStatus ?? "").trim().toLowerCase() === "approved",
    },
    {
      key: "guidance",
      label: "When to use and when not written",
      done: has(item.whenToUse) && has(item.whenNotToUse),
    },
    { key: "docs", label: "Documentation linked", done: has(item.documentationUrl) },
  ];
}
