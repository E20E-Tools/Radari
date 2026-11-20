import { AiProviderSection } from "@/components/AiProviderSection";
import { AiLimitsSection } from "@/components/AiLimitsSection";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import type { SectionProps } from "../section-props";

/** AI administration: the provider and its key, then the limit for regular users and the usage log. */
export default function AiSection(_props: SectionProps) {
  const { isAdmin } = useAuth();
  const features = useFeatures();
  if (!isAdmin || !features.allowed("ai")) return null;
  return (
    <div className="manage-cards space-y-6">
      <AiProviderSection />
      <AiLimitsSection />
    </div>
  );
}
