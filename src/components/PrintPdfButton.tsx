import { FileDown } from "lucide-react";
import { useFeature } from "@/lib/feature-provider";
import { useUiText } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog so the page (radar + charts) can be saved as a PDF. */
export function PrintPdfButton({ title, disabled = false }: { title: string; disabled?: boolean }) {
  const { settings } = useRadarStore();
  const { allowed } = useFeature("print_pdf");
  const { tx } = useUiText();
  if (!allowed) return null;
  return (
    <Button
      type="button"
      disabled={disabled}
      onClick={async () => {
        document.documentElement.dataset["colorTheme"] = settings.colorTheme ?? "classic";
        await document.fonts.ready;
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const prev = document.title;
        document.title = `${title} — ${new Date().toISOString().slice(0, 10)}`;
        window.print();
        document.title = prev;
      }}
      className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground print:hidden"
    >
      <FileDown className="size-4" /> {tx("Export PDF")}
    </Button>
  );
}
