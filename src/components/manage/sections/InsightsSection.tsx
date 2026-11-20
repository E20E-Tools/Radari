import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { UnmetSearchesReport } from "@/components/insights/UnmetSearchesReport";
import { FeedbackReport } from "@/components/insights/FeedbackReport";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { SectionProps } from "../section-props";

/** Settings → Searches & feedback: admin-only reports; each tab keeps its own feature gate. */
export default function InsightsSection({ tab, onTab }: SectionProps) {
  const { tx } = useI18n();
  const { isAdmin } = useAuth();
  const features = useFeatures();
  if (!isAdmin) return null;
  const searches = features.allowed("unmet_searches");
  const feedback = features.allowed("tech_feedback");
  const active = tab === "feedback" || !searches ? "feedback" : "searches";
  return (
    <AdminMfaRequired>
      <Tabs value={active} onValueChange={onTab}>
        <TabsList aria-label={tx("Searches & feedback views")}>
          {searches && <TabsTrigger value="searches">{tx("Unmet searches")}</TabsTrigger>}
          {feedback && <TabsTrigger value="feedback">{tx("Page feedback")}</TabsTrigger>}
        </TabsList>
        {searches && (
          <TabsContent value="searches" className="mt-4">
            <UnmetSearchesReport />
          </TabsContent>
        )}
        {feedback && (
          <TabsContent value="feedback" className="mt-4">
            <FeedbackReport />
          </TabsContent>
        )}
      </Tabs>
    </AdminMfaRequired>
  );
}
