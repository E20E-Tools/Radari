import { useState } from "react";
import { useFeatures } from "@/lib/feature-provider";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useTechnologyAccess } from "@/lib/use-technology-policy";
import { RING_COLOR_VAR, type Category, type RadarItem, type RingId } from "@/lib/radar-types";
import {
  INDICATOR_KINDS,
  computeIndicators,
  visibleKinds,
  type IndicatorKind,
} from "@/lib/radar-indicators";
import { useSiteIndicators } from "@/components/radar/use-radar-style";
import {
  daysUntilReview,
  detailActions,
  insightVisibility,
  reviewCountdown,
} from "@/lib/detail-style";
import { keyFacts, lastChange, missingLine, ringVerdict, shouldUse } from "@/lib/tech-summary";

export type IndicatorTone = "danger" | "warn" | "licence" | "info";
const TONE: Record<IndicatorKind, IndicatorTone> = {
  new: "info",
  "moved-in": "info",
  "moved-out": "info",
  "review-overdue": "danger",
  "review-soon": "warn",
  "security-blocked": "danger",
  "security-pending": "warn",
  "licence-review": "licence",
};

/**
 * All data and behaviour of the technology details panel. Layouts only decide
 * how to arrange what this returns; every permission and feature gate lives here.
 */

export function useItemDetailModel(
  item: RadarItem | null,
  opts: { frozen?: boolean; categories?: Category[] | undefined },
) {
  const frozen = !!opts.frozen;
  const { t, tx } = useI18n();
  const liveCatLabel = useCategoryLabel();
  const { items } = useRadarStore();
  const { user, canEdit: roleCanEdit, loading: authLoading } = useAuth();
  const { edit: canEdit, move: canMove, policy } = useTechnologyAccess(item?.id);
  const features = useFeatures();
  const shownInd = useSiteIndicators();
  const [editing, setEditing] = useState(false);
  const [moveRing, setMoveRing] = useState<RingId | null>(null);

  // Always render the latest stored copy so a ring move is visible immediately.
  const current = item ? (frozen ? item : (items.find((i) => i.id === item.id) ?? item)) : null;
  if (!current) return null;

  const catLabel = (id: string) => {
    const c = opts.categories?.find((c) => c.id === id);
    return c ? (c.name ?? "") : liveCatLabel(id);
  };
  const actions = detailActions({
    signedIn: !!user,
    requestsAllowed: features.allowed("requests"),
    frozen,
    canEdit,
    canMove,
  });
  const insights = insightVisibility({
    frozen,
    reviews: features.allowed("reviews"),
    dependencies: features.allowed("dependencies"),
  });
  const kinds = visibleKinds(computeIndicators(current), shownInd);
  const ringLabel = (r: RingId) => t(`ring.${r}` as never) as string;
  const summary = keyFacts(current);
  const overviewText = current.description ?? "";
  const rationaleText = current.rationale ?? "";

  return {
    current,
    frozen,
    t,
    tx,
    name: current.name ?? "",
    quadrantLabel: catLabel(current.quadrant),
    ringLabel,
    /** One-sentence meaning of the current ring. */
    verdict: ringVerdict(current.ring, ringLabel(current.ring), tx),
    /** Compact facts with empty values left out. */
    summaryFacts: summary.facts,
    /** Editors only (and never in frozen mode): "N details missing — Edit to complete". */
    missingLine: !frozen && canEdit ? missingLine(summary.missing, tx) : null,
    should: shouldUse(current),
    lastChange: lastChange(current.history),
    statusLabel: t(`status.${current.status}` as never) as string,
    ringColor: RING_COLOR_VAR[current.ring],
    badge: current.badge ? (current.badge ?? "") : null,
    /** "Not provided" is an internal sentinel; display sites translate it. */
    overview: {
      text: overviewText || "Not provided",
      lang: "en" as const,
    },
    rationale: {
      text: rationaleText || "Not provided",
      lang: "en" as const,
    },
    reviewCountdown: reviewCountdown(current.nextReviewDate, undefined, tx),
    reviewDays: daysUntilReview(current.nextReviewDate),
    indicators: kinds.map((k) => ({
      kind: k,
      label: INDICATOR_KINDS.find((x) => x.kind === k)?.label ?? "Indicators",
      tone: TONE[k],
    })),
    tags: current.tags,
    history: current.history,
    actions,
    /** Edit/move permissions still loading: layouts reserve space so the panel never jumps. */
    accessPending: !frozen && (authLoading || (roleCanEdit && policy.isPending)),
    insights,
    editing,
    startEdit: () => setEditing(true),
    stopEdit: () => setEditing(false),
    moveRing,
    requestMove: (ring: RingId) => {
      if (!actions.move || ring === current.ring) return;
      setMoveRing(ring);
    },
    cancelMove: () => setMoveRing(null),
  };
}

export type ItemDetailModel = NonNullable<ReturnType<typeof useItemDetailModel>>;
