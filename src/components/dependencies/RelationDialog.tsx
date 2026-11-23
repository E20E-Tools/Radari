import { useEffect, useId, useMemo, useState } from "react";
import { ArrowLeftRight, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { checkNewRelation, relationSentence, type MapEdge } from "@/lib/dependency-map";
import { useI18n } from "@/lib/i18n";
import type { RadarItem } from "@/lib/radar-types";
import { RELATION_INFO, type RelationType } from "@/lib/relations";

/** Relation types grouped the way people think about them. */
const TYPE_GROUPS: { label: string; types: RelationType[] }[] = [
  { label: "Uses", types: ["depends_on", "built_on", "part_of"] },
  { label: "Works with", types: ["integrates_with"] },
  { label: "Choice between", types: ["alternative_to", "replaces", "conflicts_with"] },
];

const field =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export interface NewRelation {
  source: string;
  target: string;
  type: RelationType;
  note: string;
  reason: string;
}

/** Text field with suggestions; resolves the typed name to a technology id. */
function TechField({
  id,
  label,
  items,
  value,
  onChange,
}: {
  id: string;
  label: string;
  items: readonly RadarItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  const { tl } = useI18n();
  const name = (v: string) => items.find((i) => i.id === v)?.name ?? "";
  const [text, setText] = useState(name(value));
  useEffect(() => setText(name(value)), [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const listId = `${id}-list`;
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {tl(label)}
      </label>
      <input
        id={id}
        className={field}
        list={listId}
        value={text}
        autoComplete="off"
        placeholder={tl("Type a technology name")}
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.trim().toLowerCase();
          const hit = items.find((i) => (i.name ?? i.id).toLowerCase() === t);
          onChange(hit?.id ?? "");
        }}
      />
      <datalist id={listId}>
        {items.map((i) => (
          <option key={i.id} value={i.name ?? i.id} />
        ))}
      </datalist>
    </div>
  );
}

/**
 * Add a relationship: pick the two technologies (or arrive pre-filled from a drag on the map),
 * choose the type from grouped buttons, read the sentence preview, then save. Reason is optional.
 */
export function RelationDialog({
  open,
  onOpenChange,
  items,
  edges,
  initialSource,
  initialTarget,
  busy,
  error,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: readonly RadarItem[];
  edges: readonly MapEdge[];
  initialSource: string;
  initialTarget: string;
  busy: boolean;
  error: string;
  onSave: (r: NewRelation) => void;
}) {
  const { tx, tl } = useI18n();
  const uid = useId().replaceAll(":", "");
  const [source, setSource] = useState(initialSource);
  const [target, setTarget] = useState(initialTarget);
  const [type, setType] = useState<RelationType>("depends_on");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (!open) return;
    setSource(initialSource);
    setTarget(initialTarget);
    setType("depends_on");
    setNote("");
    setReason("");
  }, [open, initialSource, initialTarget]);
  const sorted = useMemo(
    () => [...items].sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id)),
    [items],
  );
  const nameOf = (id: string) => items.find((i) => i.id === id)?.name ?? id;
  const check = checkNewRelation(source, target, type, edges);
  const info = RELATION_INFO[type];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{tx("Add a relationship")}</DialogTitle>
          <DialogDescription>
            {tx("Link two technologies and say how they relate.")}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
            <TechField
              id={`${uid}-from`}
              label="From"
              items={sorted}
              value={source}
              onChange={setSource}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={tx("Swap the two technologies")}
              title={tx("Swap the two technologies")}
              onClick={() => {
                setSource(target);
                setTarget(source);
              }}
            >
              <ArrowLeftRight className="size-4" aria-hidden="true" />
            </Button>
            <TechField
              id={`${uid}-to`}
              label="To"
              items={sorted}
              value={target}
              onChange={setTarget}
            />
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium text-foreground">
              {tx("Relationship")}
            </legend>
            {TYPE_GROUPS.map((g) => (
              <div key={g.label} className="flex flex-wrap items-center gap-2">
                <span className="w-28 shrink-0 text-xs text-muted-foreground">{tl(g.label)}</span>
                {g.types.map((t) => (
                  <label
                    key={t}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40 ${type === t ? "border-foreground bg-muted font-medium text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
                  >
                    <input
                      type="radio"
                      name={`${uid}-type`}
                      value={t}
                      checked={type === t}
                      onChange={() => setType(t)}
                      className="sr-only"
                    />
                    <svg width="18" height="6" aria-hidden="true">
                      <line
                        x1="0"
                        y1="3"
                        x2="18"
                        y2="3"
                        stroke={RELATION_INFO[t].color}
                        strokeWidth="2.5"
                        strokeDasharray={RELATION_INFO[t].dash}
                      />
                    </svg>
                    {tl(RELATION_INFO[t].word)}
                  </label>
                ))}
              </div>
            ))}
          </fieldset>
          <div
            className="rounded-md border border-border bg-muted/40 p-3 text-sm"
            aria-live="polite"
          >
            <p className="font-medium text-foreground">
              {source && target
                ? relationSentence(nameOf(source), type, nameOf(target))
                : tx("Choose two technologies to see the sentence.")}
            </p>
            <p className="text-muted-foreground">{tl(info.hint)}</p>
          </div>
          <div className="grid gap-1">
            <label htmlFor={`${uid}-note`} className="text-sm font-medium text-foreground">
              {tx("Note (optional)")}
            </label>
            <input
              id={`${uid}-note`}
              className={field}
              maxLength={280}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={tx("Shared message queue for order events")}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor={`${uid}-reason`} className="text-sm font-medium text-foreground">
              {tx("Reason (optional)")}
            </label>
            <input
              id={`${uid}-reason`}
              className={field}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={tx("Agreed in the architecture review")}
            />
          </div>
          {check.error && (source || target) && (
            <p role="alert" className="text-sm text-destructive">
              {tl(check.error)}
            </p>
          )}
          {check.warning && (
            <p role="status" className="flex items-start gap-1.5 text-sm text-foreground">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              {tl(check.warning)}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tx("Cancel")}
          </Button>
          <Button
            type="button"
            disabled={busy || !!check.error}
            onClick={() =>
              onSave({ source, target, type, note: note.trim(), reason: reason.trim() })
            }
          >
            {busy ? tx("Saving…") : tx("Add relationship")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
