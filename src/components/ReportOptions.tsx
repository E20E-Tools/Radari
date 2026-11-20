import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export function ReportOptions({
  title,
  summary,
  children,
}: {
  title: string;
  summary?: string | undefined;
  children: ReactNode;
}) {
  return (
    <Collapsible className="group border-b border-border py-2 print:hidden">
      <CollapsibleTrigger asChild>
        <Button
          variant="ghost"
          className="h-auto min-h-11 w-full justify-between gap-3 whitespace-normal px-0 text-start hover:bg-transparent"
        >
          <span className="min-w-0">
            {title}
            {summary && (
              <span className="ms-2 text-xs font-normal text-muted-foreground">{summary}</span>
            )}
          </span>
          <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pb-4 pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}
