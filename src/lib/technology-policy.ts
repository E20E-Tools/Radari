import type { RadarItem } from "./radar-types";

export const LICENSE_CHOICES = ["Commercial", "Opensource"] as const;
export interface TechnologyCapability {
  itemId: string;
  metadata: boolean;
  cybersecurity: boolean;
  move: boolean;
  delete: boolean;
  quadrants: string[];
  baseline: string | null;
  reviewLimit: string | null;
  ownerId: string | null;
}
export interface TechnologyPolicy {
  installed: boolean;
  items: TechnologyCapability[];
  createQuadrants: string[];
}

/** Matches PostgreSQL calendar-month arithmetic, including month-end clamping. */
export function sixMonthLimit(baseline: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseline)) return null;
  const date = new Date(`${baseline}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== baseline) return null;
  const month = date.getUTCMonth() + 6;
  const end = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0));
  return new Date(
    Date.UTC(date.getUTCFullYear(), month, Math.min(date.getUTCDate(), end.getUTCDate())),
  )
    .toISOString()
    .slice(0, 10);
}

export function policyErrors(
  draft: RadarItem,
  original: RadarItem | null,
  capability?: TechnologyCapability,
): string[] {
  const errors: string[] = [];
  if (
    (!original || draft.license !== original.license) &&
    !LICENSE_CHOICES.some((v) => v === draft.license)
  )
    errors.push("Choose Commercial or Opensource for License.");
  if (capability && draft.securityStatus !== original?.securityStatus && !capability.cybersecurity)
    errors.push(
      "Only Admin or an authorized Cybersecurity approver can change Cybersecurity Approval.",
    );
  if (draft.nextReviewDate && draft.nextReviewDate !== original?.nextReviewDate && capability) {
    if (!capability.reviewLimit)
      errors.push(
        "A verified creation date or completed review is required before setting a review date.",
      );
    else if (draft.nextReviewDate > capability.reviewLimit)
      errors.push(`Next review must be on or before ${capability.reviewLimit}.`);
  }
  return errors;
}

/** Classification suggestions only — never a stored-data rewrite. */
export function proposeLicense(value: string): { proposed: string | null; reason: string } {
  const license = value.trim().toLowerCase();
  if (["apache-2.0", "apache 2.0", "mit", "agpl-3.0"].includes(license))
    return {
      proposed: "Opensource",
      reason: "Recognized open-source license; confirm the actual product/version.",
    };
  if (license === "proprietary")
    return {
      proposed: "Commercial",
      reason: "Proprietary license; confirm the applicable product contract.",
    };
  if (LICENSE_CHOICES.some((v) => v.toLowerCase() === license))
    return { proposed: value, reason: "Already uses an approved category." };
  return {
    proposed: null,
    reason: "Needs product/version and license review; no automatic classification.",
  };
}
