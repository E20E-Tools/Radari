import { useI18n } from "@/lib/i18n";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiBudgetSection } from "@/components/AiBudgetSection";
import { AiProviderSection } from "@/components/AiProviderSection";
import { AiCostAnalytics } from "@/components/AiCostAnalytics";
import { AiStatsSection } from "@/components/AiStatsSection";
import { AiSecuritySection } from "@/components/AiSecuritySection";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import type { SectionProps } from "../section-props";

/** AI administration in three tabs; each panel keeps its own server checks. */
export default function AiSection({ tab, onTab }: SectionProps) {
  const { tx } = useI18n();
  const { isAdmin } = useAuth();
  const features = useFeatures();
  if (!isAdmin || !features.allowed("ai")) return null;
  return (
    <Tabs value={tab ?? "budget"} onValueChange={onTab}>
      <TabsList aria-label={tx("AI settings")} className="flex h-auto flex-wrap">
        <TabsTrigger value="budget">{tx("Provider & budget")}</TabsTrigger>
        <TabsTrigger value="usage">{tx("Usage & pricing")}</TabsTrigger>
        <TabsTrigger value="protection">{tx("Protection")}</TabsTrigger>
      </TabsList>
      <TabsContent value="budget" className="manage-cards mt-4 space-y-6">
        <AiProviderSection />
        <AiBudgetSection />
      </TabsContent>
      <TabsContent value="usage" className="manage-cards mt-4 space-y-6">
        <AiCostAnalytics />
        <AiStatsSection />
      </TabsContent>
      <TabsContent value="protection" className="manage-cards mt-4 space-y-6">
        <AiSecuritySection />
      </TabsContent>
    </Tabs>
  );
}
