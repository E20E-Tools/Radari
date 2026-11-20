import { useRef, useState, type SetStateAction } from "react";
import { ItemEditorModal } from "@/components/ItemEditorModal";
import { useRadarStore } from "@/lib/radar-store";
import { useTechnologyAccess } from "@/lib/use-technology-policy";
import { useAuth } from "@/lib/auth";
import { policyErrors } from "@/lib/technology-policy";
import { prepareItemEdit } from "@/lib/item-edit";
import type { RadarItem } from "@/lib/radar-types";

/** All entry points use the same complete technology form as Settings. */
export function ItemEditModal({
  item,
  onClose,
  isNew = false,
  source = "modal",
}: {
  item: RadarItem;
  onClose: () => void;
  /** New technology: `item.id` is allocated once by the caller and kept across retries. */
  isNew?: boolean;
  source?: "modal" | "manage";
}) {
  const { upsert, revisionOf } = useRadarStore();
  const access = useTechnologyAccess(item.id);
  const { canEdit: roleCanEdit } = useAuth();
  const canEdit = isNew ? roleCanEdit : access.edit;
  const { policy, capability } = access;
  const [original] = useState(item);
  // Immutable base revision for this edit session: a Realtime update never rebases the draft.
  const [baseRevision] = useState(() => (isNew ? null : (revisionOf(item.id) ?? null)));
  const [draft, setDraft] = useState<RadarItem | null>(item);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);

  const changeDraft = (next: SetStateAction<RadarItem | null>) => {
    if (pending.current) return;
    setError("");
    setDraft(next);
    if (next === null) onClose();
  };

  const save = async () => {
    if (!draft || !canEdit || pending.current) return;
    // A new technology has no previous placement: choosing its section/ring is not a move.
    const prepared = prepareItemEdit(
      draft,
      isNew ? { ...draft, id: original.id } : original,
      reason,
    );
    if (!isNew && policy.data?.installed)
      prepared.errors.push(...policyErrors(draft, original, capability));
    if (prepared.errors.length) {
      setError(prepared.errors.join("\n"));
      return;
    }
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const ok = await upsert(prepared.item, {
        reason: prepared.reason,
        source,
        baseRevision,
        create: isNew,
      });
      if (ok) onClose();
      else
        setError(
          "Your changes were not saved. Review the error and try again; your draft is still here.",
        );
    } catch {
      setError("Could not save the technology. Your draft is still here; please try again.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  if (!draft || !canEdit) return null;
  return (
    <ItemEditorModal
      draft={draft}
      setDraft={changeDraft}
      isNew={isNew}
      moveReason={reason}
      setMoveReason={setReason}
      save={() => void save()}
      saving={saving}
      error={error}
    />
  );
}
