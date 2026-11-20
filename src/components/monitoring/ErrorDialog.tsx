import { useI18n } from "@/lib/i18n";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CATEGORY_LABELS, type ErrorGroup, type ErrorStatus } from "@/lib/error-monitoring";
import { setErrorStatus } from "@/lib/monitoring.functions";
import { fmt, STATUS_TEXT } from "./shared";

export function ErrorDialog({
  error,
  admin,
  onClose,
}: {
  error: ErrorGroup | null;
  admin: boolean;
  onClose: () => void;
}) {
  const { tl, tx } = useI18n();
  const save = useServerFn(setErrorStatus);
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (status: ErrorStatus) => save({ data: { id: error!.id, status } }),
    onSuccess: () => {
      toast.success(tx("Status updated."));
      void qc.invalidateQueries({ queryKey: ["error-search"] });
      void qc.invalidateQueries({ queryKey: ["error-summary"] });
      onClose();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <Dialog open={!!error} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        {error && (
          <>
            <DialogHeader>
              <DialogTitle>{tl(CATEGORY_LABELS[error.category])}</DialogTitle>
              <DialogDescription>
                {error.trust === "client_reported"
                  ? tx(
                      "Reported by a browser (untrusted). Sensitive values were removed before storage.",
                    )
                  : tx("Recorded on the server. Sensitive values were removed before storage.")}
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">{tx("Error ID")}</dt>
              <dd className="font-mono text-xs">{error.id}</dd>
              <dt className="text-muted-foreground">{tx("Severity")}</dt>
              <dd>{error.severity}</dd>
              <dt className="text-muted-foreground">{tx("Module")}</dt>
              <dd className="break-all">{error.module}</dd>
              <dt className="text-muted-foreground">{tx("Environment")}</dt>
              <dd>
                {error.environment}
                {error.appVersion ? ` · ${error.appVersion}` : ""}
              </dd>
              <dt className="text-muted-foreground">{tx("Request ID")}</dt>
              <dd className="font-mono text-xs">{error.requestId ?? "—"}</dd>
              <dt className="text-muted-foreground">{tx("Occurrences")}</dt>
              <dd>{error.occurrences}</dd>
              <dt className="text-muted-foreground">{tx("First / last seen")}</dt>
              <dd>
                {fmt(error.firstSeen)} / {fmt(error.lastSeen)}
              </dd>
              <dt className="text-muted-foreground">{tx("Status")}</dt>
              <dd>{tl(STATUS_TEXT[error.status])}</dd>
              <dt className="text-muted-foreground">{tx("Message")}</dt>
              <dd className="break-words">{error.message}</dd>
            </dl>
            {admin ? (
              error.stack ? (
                <pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 text-xs">
                  {error.stack}
                </pre>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {tx("No stack trace was recorded.")}
                </p>
              )
            ) : (
              <p className="text-xs text-muted-foreground">
                {tx("Stack traces are visible to admins only.")}
              </p>
            )}
            {admin && (
              <div className="flex flex-wrap gap-2">
                {(["acknowledged", "resolved", "ignored", "new"] as const)
                  .filter((s) => s !== error.status)
                  .map((s) => (
                    <Button
                      key={s}
                      size="sm"
                      variant="outline"
                      disabled={m.isPending}
                      onClick={() => m.mutate(s)}
                    >
                      {s === "new"
                        ? tx("Reopen")
                        : tx("Mark {v}", { v: STATUS_TEXT[s].toLowerCase() })}
                    </Button>
                  ))}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
