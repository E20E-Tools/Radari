import type { RadarItem } from "./radar-types";

export type GuidanceKey =
  | "recommendedAlternative"
  | "whenToUse"
  | "whenNotToUse"
  | "techChampion"
  | "teamsUsing"
  | "license"
  | "securityStatus"
  | "nextReviewDate"
  | "documentationUrl"
  | "adrUrl";

export const GUIDANCE_GROUPS: {
  title: string;
  fields: {
    key: GuidanceKey;
    label: string;
    kind: "text" | "long" | "date" | "url" | "security";
    placeholder?: string;
  }[];
}[] = [
  {
    title: "Recommended alternatives",
    fields: [
      {
        key: "recommendedAlternative",
        label: "Recommended alternative",
        kind: "text",
        placeholder: "Use Kubernetes instead",
      },
      { key: "whenToUse", label: "When to use", kind: "long" },
      { key: "whenNotToUse", label: "When not to use", kind: "long" },
    ],
  },
  {
    title: "Owner & Department",
    fields: [
      {
        key: "techChampion",
        label: "Owner",
        kind: "text",
        placeholder: "Platform team · #platform-help",
      },
      { key: "teamsUsing", label: "Department", kind: "long" },
    ],
  },
  {
    title: "Licences & governance",
    fields: [
      { key: "license", label: "License", kind: "text", placeholder: "Apache 2.0" },
      { key: "securityStatus", label: "Cybersecurity Approval", kind: "security" },
      { key: "nextReviewDate", label: "Next review date", kind: "date" },
    ],
  },
  {
    title: "References & links",
    fields: [
      {
        key: "documentationUrl",
        label: "Official documentation",
        kind: "url",
        placeholder: "https://",
      },
      { key: "adrUrl", label: "Internal ADR / RFC", kind: "url", placeholder: "https://" },
    ],
  },
];

export const SECURITY_OPTIONS = ["", "Approved", "Pending review", "Not approved"] as const;

/** Only http(s) links are rendered as clickable. */
export function safeUrl(v: string | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export function hasGuidance(item: RadarItem, keys: GuidanceKey[]) {
  return keys.some((k) => (item[k] ?? "").trim() !== "");
}
