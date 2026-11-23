import { riyadhDate } from "@/lib/evaluation-reminder";
import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { RequestAiAdvice } from "./RequestAiAdvice";
import { useRadarStore } from "@/lib/radar-store";
import { useTechnologyAccess } from "@/lib/use-technology-policy";
import { prepareRingMove, suggestMoveReason } from "@/lib/ring-move";
import type { RadarItem, RingId } from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";

export function RingMoveDialog({
  item,
  ring,
  onClose,
}: {
  item: RadarItem;
  ring: RingId;
  onClose: () => void;
}) {
  const { upsert } = useRadarStore();
  const { t, tx } = useI18n();
  const { move } = useTechnologyAccess(item.id);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const suggestion = suggestMoveReason(item.rationale);
  const save = async () => {
    if (!move || pending.current) return;
    const prepared = prepareRingMove(item, ring, reason, riyadhDate(new Date()));
    if (!prepared) {
      setError(tx("Enter a reason of at least five characters."));
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (await upsert(prepared.item, { reason: prepared.reason, source: "detail" })) onClose();
      else setError(tx("The move was not saved. Your reason is still here."));
    } catch {
      setError(tx("Could not save the move. Your reason is still here."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{tx("Move {name}", { name: item.name ?? "" })}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">
          {t(`ring.${item.ring}` as never)} → {t(`ring.${ring}` as never)}
        </p>
        <label className="text-sm">
          {tx("Reason for ring move (required)")}
          <Textarea
            value={reason}
            maxLength={300}
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        {suggestion && !reason.trim() && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={busy}
            onClick={() => setReason(suggestion)}
          >
            {tx("Start from the rationale")}
          </Button>
        )}
        <RequestAiAdvice
          draft={{
            kind: "move",
            name: item.name,
            quadrant: item.quadrant,
            ring,
            fromRing: item.ring,
            description: item.description,
            reason,
          }}
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {tx("Cancel")}
          </Button>
          <Button disabled={busy || !move || reason.trim().length < 5} onClick={() => void save()}>
            {busy ? tx("Saving…") : tx("Confirm move")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
