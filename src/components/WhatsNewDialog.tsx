import { Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import type { WhatsNewEntry } from "@/lib/whats-new";

/** Recent changes in plain language (Help › What's new). */
export function WhatsNewDialog({
  open,
  onOpenChange,
  entries,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entries: WhatsNewEntry[];
}) {
  const { tx, fmtDate } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogTitle className="flex items-center gap-2">
          <Sparkles className="size-5 text-primary" aria-hidden="true" />
          {tx("What's new")}
        </DialogTitle>
        <DialogDescription>{tx("Recent changes you can see in the app.")}</DialogDescription>
        <ol className="mt-2 space-y-4">
          {entries.map((e) => (
            <li key={e.id} className="border-s-2 border-primary/40 ps-3">
              <p className="text-xs text-muted-foreground">
                {fmtDate(`${e.date}T12:00:00`, { dateStyle: "medium" })}
              </p>
              <p className="font-medium text-foreground">{tx(e.title)}</p>
              <p className="text-sm text-muted-foreground">{tx(e.body)}</p>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
