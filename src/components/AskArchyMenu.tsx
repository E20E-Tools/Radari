import archyPortrait from "@/assets/archy/archy.webp";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FeatureGate } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { askAssistant } from "@/lib/assistant-prompt";

/** "Ask Archy" with questions about the page you are on; opens the chat prefilled, never sends. */
export function AskArchyMenu({
  questions,
  className = "",
}: {
  questions: string[];
  className?: string;
}) {
  const { tx } = useI18n();
  return (
    <FeatureGate feature="ai_assistant">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" variant="outline" className={`print:hidden ${className}`}>
            <img
              src={archyPortrait}
              alt=""
              width={22}
              height={22}
              className="size-[22px] shrink-0 object-contain"
            />
            {tx("Ask Archy")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-sm">
          <DropdownMenuLabel>{tx("Ask about this page")}</DropdownMenuLabel>
          {questions.map((q) => (
            <DropdownMenuItem
              key={q}
              className="whitespace-normal"
              onSelect={() => askAssistant(q)}
            >
              {q}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </FeatureGate>
  );
}
