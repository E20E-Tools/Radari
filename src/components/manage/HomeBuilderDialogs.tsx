import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import type { HomeConfig } from "@/lib/home-layout";
import { formatDateTime } from "@/lib/format-date";

type Version = HomeConfig["history"][number];

/** Published versions list with preview and restore; markup unchanged from HomePageBuilder. */
export function HomeHistoryDialog({
  open,
  onOpenChange,
  history,
  userId,
  restoreDisabled,
  onPreview,
  onRestore,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  history: HomeConfig["history"];
  userId: string | undefined;
  restoreDisabled: boolean;
  onPreview: (v: Version) => void;
  onRestore: (v: Version) => Promise<void>;
}) {
  const { tx } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tx("Published versions")}</DialogTitle>
        </DialogHeader>
        {!history.length && (
          <p className="text-sm text-muted-foreground">{tx("No published versions yet.")}</p>
        )}
        <ul className="max-h-96 overflow-y-auto">
          {history.map((v) => (
            <li key={v.id} className="border-b border-border py-3">
              <p className="break-all text-xs">
                {formatDateTime(v.at)} ·{" "}
                {v.actor === userId ? tx("You") : v.actorName || v.actor.slice(0, 8)}
              </p>
              <div className="mt-2 flex gap-2">
                <Button variant="outline" onClick={() => onPreview(v)}>
                  {tx("Preview")}
                </Button>
                <Button disabled={restoreDisabled} onClick={() => void onRestore(v)}>
                  {tx("Restore")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Typed RESET confirmation; markup unchanged from HomePageBuilder. */
export function HomeResetDialog({
  open,
  onOpenChange,
  value,
  onValueChange,
  busy,
  onReset,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onValueChange: (v: string) => void;
  busy: boolean;
  onReset: () => Promise<void>;
}) {
  const { tx } = useI18n();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tx("Reset to today's default layout")}</DialogTitle>
        </DialogHeader>
        <label className="text-sm">
          {tx("Type RESET")}
          <input
            aria-label={tx("Reset confirmation")}
            value={value}
            onChange={(e) => onValueChange(e.target.value)}
            className="mt-2 h-10 w-full rounded-md border border-border bg-background px-3"
          />
        </label>
        <Button disabled={value !== "RESET" || busy} onClick={() => void onReset()}>
          {tx("Reset layout")}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
