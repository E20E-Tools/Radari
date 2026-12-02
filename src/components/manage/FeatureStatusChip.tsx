import { Link } from "@tanstack/react-router";
import { ToggleRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useFeatures } from "@/lib/feature-provider";
import { FEATURES, featureState } from "@/lib/features";

/**
 * Settings section header: whether the feature switch behind this section (or its open tab) is
 * on, with a link to that switch in System health → Features. Status only; switching still
 * happens there, behind its MFA, confirmation and reason.
 */
export function FeatureStatusChip({ featureKey }: { featureKey: string | undefined }) {
  const { tx, tl } = useI18n();
  const features = useFeatures();
  const def = FEATURES.find((f) => f.key === featureKey);
  if (!featureKey || !def || def.core) return null;
  const on = featureState(featureKey, features.flags).enabled;
  return (
    <Link
      to="/manage"
      search={{ section: "health", tab: "features" }}
      hash={`feature-${featureKey}`}
      className={`touch-hit inline-flex min-h-6 items-center gap-1 rounded-full border px-2 text-xs font-medium hover:underline ${
        on
          ? "border-primary/40 bg-primary/10 text-primary-ink"
          : "border-border bg-muted text-muted-foreground"
      }`}
      aria-label={tx("{name} is {state}. Open its switch", {
        name: tl(def.nameEn),
        state: on ? tx("on") : tx("off"),
      })}
    >
      <ToggleRight className="size-3.5" aria-hidden="true" />
      {tl(def.nameEn)}: {on ? tx("On") : tx("Off")}
    </Link>
  );
}
