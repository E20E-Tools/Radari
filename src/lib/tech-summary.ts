/**
 * Pure helpers for the technology quick panel and full page: what to say and
 * which facts/tabs to show. Display only; never decides access.
 */
import { safeUrl } from "./item-guidance";
import type { RadarItem, RingId } from "./radar-types";
import { enTr, type Tr, type UiText } from "./i18n";

const VERDICT: Record<RingId, UiText> = {
  adopt: "proven here; use it by default where it fits",
  trial: "use it on real projects that can handle some risk",
  assess: "explore it in a small trial before any project commitment",
  hold: "don't start new work with it; plan to move away",
};

/** One sentence from the ring's meaning, e.g. "Assess — explore it in a small trial…". */
export function ringVerdict(ring: RingId, label: string, tr: Tr = enTr): string {
  return `${label} — ${tr(VERDICT[ring])}`;
}

export type FactKey = "owner" | "licence" | "security" | "review" | "docs";
export interface Fact {
  key: FactKey;
  label: UiText;
  value: string;
  /** Safe link for documentation. */
  url?: string | null;
}

/** Owner, Licence, Security, Next review, Documentation. Empty values are left out; `missing` counts them. */
export function keyFacts(
  item: Pick<
    RadarItem,
    "techChampion" | "license" | "securityStatus" | "nextReviewDate" | "documentationUrl"
  >,
): {
  facts: Fact[];
  missing: number;
} {
  const all: Fact[] = [
    { key: "owner", label: "Owner", value: (item.techChampion ?? "").trim() },
    { key: "licence", label: "Licence", value: (item.license ?? "").trim() },
    { key: "security", label: "Security", value: (item.securityStatus ?? "").trim() },
    { key: "review", label: "Next review", value: (item.nextReviewDate ?? "").trim() },
    {
      key: "docs",
      label: "Documentation",
      value: (item.documentationUrl ?? "").trim(),
      url: safeUrl(item.documentationUrl),
    },
  ];
  const facts = all.filter((f) => f.value !== "");
  return { facts, missing: all.length - facts.length };
}

/** "3 details missing — Edit to complete" (editors only); null when nothing is missing. */
export function missingLine(missing: number, tr: Tr = enTr): string | null {
  if (missing <= 0) return null;
  return missing === 1
    ? tr("1 detail missing — Edit to complete")
    : tr("{n} details missing — Edit to complete", { n: missing });
}

export interface ShouldUseField {
  key: "whenToUse" | "whenNotToUse" | "recommendedAlternative";
  label: UiText;
  value: string;
}
/** "Should I use it?" fields that have content; `useRationale` when all are empty. */
export function shouldUse(
  item: Pick<RadarItem, "whenToUse" | "whenNotToUse" | "recommendedAlternative" | "rationale">,
): {
  fields: ShouldUseField[];
  useRationale: boolean;
} {
  const fields = (
    [
      { key: "whenToUse", label: "When to use", value: (item.whenToUse ?? "").trim() },
      { key: "whenNotToUse", label: "When not to use", value: (item.whenNotToUse ?? "").trim() },
      {
        key: "recommendedAlternative",
        label: "Recommended alternative",
        value: (item.recommendedAlternative ?? "").trim(),
      },
    ] as ShouldUseField[]
  ).filter((f) => f.value !== "");
  return { fields, useRationale: fields.length === 0 && !!(item.rationale ?? "").trim() };
}

export interface LastChange {
  date: string;
  from: RingId | null;
  to: RingId;
  note: string;
}
/** Latest history entry (history is stored oldest first) with the ring it came from. */
export function lastChange(history: RadarItem["history"]): LastChange | null {
  if (!history?.length) return null;
  const last = history[history.length - 1]!;
  const prev = history.length > 1 ? history[history.length - 2]! : null;
  return {
    date: last.date,
    from: prev && prev.ring !== last.ring ? prev.ring : null,
    to: last.ring,
    note: (last.note || "").trim(),
  };
}

export type TechTab =
  "overview" | "journey" | "guidance" | "details" | "usage" | "governance" | "discussion";
export interface TabInput {
  canEdit: boolean;
  signedIn: boolean;
  hasGuidance: boolean;
  hasDetails: boolean;
  /** Team usage, used-by/dependencies or related technologies. */
  hasUsage: boolean;
  /** Ring history, assessments or committee decisions available. */
  hasGovernance: boolean;
  discussionAllowed: boolean;
}
/** Full-page tabs: only those with content or that the user can act on. */
export function techPageTabs(p: TabInput): TechTab[] {
  // The journey (stages and what happened in each) is always available.
  const tabs: TechTab[] = ["overview", "journey"];
  if (p.hasGuidance || p.canEdit) tabs.push("guidance");
  if (p.hasDetails || p.canEdit) tabs.push("details");
  if (p.hasUsage) tabs.push("usage");
  if (p.hasGovernance) tabs.push("governance");
  if (p.discussionAllowed && p.signedIn) tabs.push("discussion");
  return tabs;
}

/** 0..3 position of the ring from Adopt (inner) to Hold (outer). */
export const RING_ORDER: RingId[] = ["adopt", "trial", "assess", "hold"];
