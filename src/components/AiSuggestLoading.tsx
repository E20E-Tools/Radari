import { AnalyzePage, AnalyzeSkeleton } from "@/components/analyze/AnalyzePage";
import { useI18n } from "@/lib/i18n";

export function AiSuggestLoading() {
  const { tx } = useI18n();
  return (
    <div aria-busy="true">
      <AnalyzePage
        path="/ai-suggest"
        title={tx("AI Suggest")}
        description={tx(
          "Monthly AI ideas for new technologies and ring moves, reviewed by admins.",
        )}
      >
        <AnalyzeSkeleton label={tx("Loading AI suggestions")} />
      </AnalyzePage>
    </div>
  );
}
