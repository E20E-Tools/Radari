import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { GovBoard } from "@/lib/gov.functions";
import {
  ITEM_KIND_LABEL,
  RISK_LABEL,
  type GovItem,
  type ItemKind,
  type Risk,
  type Ring,
} from "@/lib/gov";
import { useGovMutate } from "./query";
import { Field } from "./ui";
import { fieldClass } from "./ui-helpers";

const RINGS: Ring[] = ["adopt", "trial", "assess", "hold"];

/** Create or edit a committee item. Requests arrive from the Requests screen instead. */
export function ItemDialog({
  board,
  item,
  open,
  onOpenChange,
  onSaved,
}: {
  board: GovBoard;
  item: GovItem | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSaved?: (id: string) => void;
}) {
  const { run, busy } = useGovMutate();
  const blank = {
    kind: "ring_move" as ItemKind,
    title: "",
    summary: "",
    technology_id: "",
    proposed_ring: "" as Ring | "",
    risk: "medium" as Risk,
    fast_track: false,
    presenter_member: "",
  };
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (!open) return;
    setF(
      item
        ? {
            kind: item.kind,
            title: item.title,
            summary: item.summary,
            technology_id: item.technology_id ?? "",
            proposed_ring: item.proposed_ring ?? "",
            risk: item.risk,
            fast_track: item.fast_track,
            presenter_member: item.presenter_member ?? "",
          }
        : blank,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const titleErr =
    f.title.trim().length < 3 ? "Give the item a title (at least 3 characters)." : "";
  const save = async () => {
    if (titleErr) return;
    const id = await run(
      {
        op: "item_save",
        id: item?.id ?? null,
        p: {
          kind: f.kind,
          title: f.title.trim(),
          summary: f.summary.trim(),
          technology_id: f.technology_id,
          proposed_ring: f.proposed_ring,
          risk: f.risk,
          fast_track: f.risk === "low" && f.fast_track,
          presenter_member: f.presenter_member,
        },
      },
      item ? "Item updated" : "Item submitted to the committee",
    );
    if (id !== false) {
      onOpenChange(false);
      if (id) onSaved?.(id);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{item ? `Edit GOV-${item.ref}` : "New committee item"}</DialogTitle>
          <DialogDescription>
            Items start as Submitted. The deadline is set from the committee rules.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Type">
            <select
              className={fieldClass}
              value={f.kind}
              onChange={(e) => set("kind", e.target.value as ItemKind)}
            >
              {Object.entries(ITEM_KIND_LABEL)
                .filter(([k]) => k !== "request" || f.kind === "request")
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Title">
            <input
              className={fieldClass}
              maxLength={200}
              value={f.title}
              aria-invalid={!!titleErr && f.title.length > 0}
              onChange={(e) => set("title", e.target.value)}
            />
          </Field>
          <Field label="What is asked, and why" hint="The committee reads this before the meeting.">
            <textarea
              className={fieldClass}
              rows={4}
              maxLength={4000}
              value={f.summary}
              onChange={(e) => set("summary", e.target.value)}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Technology">
              <select
                className={fieldClass}
                value={f.technology_id}
                onChange={(e) => set("technology_id", e.target.value)}
              >
                <option value="">None</option>
                {board.technologies.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.ring ? ` (${t.ring})` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Proposed ring">
              <select
                className={fieldClass}
                value={f.proposed_ring}
                onChange={(e) => set("proposed_ring", e.target.value as Ring | "")}
              >
                <option value="">No ring change</option>
                {RINGS.map((r) => (
                  <option key={r} value={r}>
                    {r[0]?.toUpperCase()}
                    {r.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Risk">
              <select
                className={fieldClass}
                value={f.risk}
                onChange={(e) => set("risk", e.target.value as Risk)}
              >
                {Object.entries(RISK_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Presenter">
              <select
                className={fieldClass}
                value={f.presenter_member}
                onChange={(e) => set("presenter_member", e.target.value)}
              >
                <option value="">Not set</option>
                {board.members
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <label
            className={`flex items-start gap-2 text-sm ${f.risk === "low" ? "" : "opacity-60"}`}
          >
            <input
              type="checkbox"
              className="mt-1"
              disabled={f.risk !== "low"}
              checked={f.risk === "low" && f.fast_track}
              onChange={(e) => set("fast_track", e.target.checked)}
            />
            <span>
              Fast track
              <span className="block text-xs text-muted-foreground">
                Low-risk items only: the chair decides alone and reports it at the next meeting.
              </span>
            </span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !!titleErr}>
            {busy ? "Saving…" : item ? "Save changes" : "Submit item"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
