import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { ConfirmDialog } from "./ConfirmDialogView";

interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  /** Reversible choices (e.g. a draft reset before Save) omit the "cannot be undone" note. */
  reversible?: boolean;
}

/** Await a presentation-only decision; cancellation always resolves false. */
export function useConfirmDialog() {
  const { tx, tl } = useI18n();
  const [pending, setPending] = useState<{
    description: string;
    opts: ConfirmOptions;
    resolve: (value: boolean) => void;
  } | null>(null);
  const confirm = (description: string, opts: ConfirmOptions = {}) =>
    new Promise<boolean>((resolve) => setPending({ description, opts, resolve }));
  const finish = (value: boolean) => {
    pending?.resolve(value);
    setPending(null);
  };
  const opts = pending?.opts ?? {};
  const confirmationDialog = (
    <ConfirmDialog
      open={!!pending}
      onOpenChange={(open) => {
        if (!open) finish(false);
      }}
      destructive={!opts.reversible}
      title={opts.title ?? tx("Are you sure?")}
      description={
        opts.reversible
          ? (pending?.description ?? "")
          : `${pending?.description ?? ""}\n\n${tl("This action cannot be undone.")}`
      }
      confirmLabel={opts.confirmLabel ?? tx("Confirm")}
      cancelLabel={tx("Cancel")}
      onConfirm={() => finish(true)}
    />
  );
  return { confirm, confirmationDialog };
}
