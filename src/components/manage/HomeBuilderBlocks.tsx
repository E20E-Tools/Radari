import type { ReactNode } from "react";
import { useSortable, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Minus,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { CUSTOM_BLOCKS, type HomeBlock } from "@/lib/home-layout";

type Device = "desktop" | "tablet" | "mobile";

/** Drag handle wrapper shared by the block list and the canvas; markup unchanged. */
export function HomeSortableBlock({
  block,
  children,
  canvas = false,
}: {
  block: HomeBlock;
  children: ReactNode;
  canvas?: boolean;
}) {
  const { tx } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: `${canvas ? "canvas" : "list"}:${block.id}`,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={canvas ? "relative" : "rounded-md border border-border bg-card p-2"}
      data-sortable={block.id}
    >
      <Button
        size="icon"
        variant="ghost"
        className="h-9 w-9 shrink-0 touch-none"
        aria-label={tx("Drag {id}", { id: block.id })}
        title={tx("Drag {id}", { id: block.id })}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </Button>
      {children}
    </div>
  );
}

/** Selected/resize frame around one block on the live canvas; markup unchanged. */
export function HomeCanvasBlock({
  block: b,
  selected,
  device,
  onSelect,
  onChange,
  children,
}: {
  block: HomeBlock;
  selected: boolean;
  device: Device;
  onSelect: () => void;
  onChange: (block: HomeBlock) => void;
  children: ReactNode;
}) {
  const { tx } = useI18n();
  return (
    <div
      className={`rounded-md border ${selected ? "border-primary ring-1 ring-primary" : "border-border"}`}
    >
      <HomeSortableBlock block={b} canvas>
        <Button
          variant="ghost"
          className="h-8 max-w-full truncate text-xs"
          onClick={onSelect}
          aria-label={tx("Select {id}", { id: b.id })}
        >
          {b.id}
        </Button>
        <div onClick={onSelect}>{children}</div>
        <div className="flex justify-end">
          <Button
            size="icon"
            variant="ghost"
            aria-label={tx("Narrow {id}", { id: b.id })}
            onClick={() =>
              onChange({
                ...b,
                [device]: { ...b[device], span: Math.max(1, b[device].span - 1) },
              })
            }
          >
            <Minus className="size-3" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={tx("Widen {id}", { id: b.id })}
            onClick={() =>
              onChange({
                ...b,
                [device]: { ...b[device], span: Math.min(12, b[device].span + 1) },
              })
            }
          >
            <Plus className="size-3" />
          </Button>
          <input
            aria-label={tx("Resize {id}", { id: b.id })}
            type="range"
            min={1}
            max={12}
            value={b[device].span}
            onChange={(e) =>
              onChange({ ...b, [device]: { ...b[device], span: Number(e.target.value) } })
            }
            className="w-20 accent-primary"
          />
        </div>
      </HomeSortableBlock>
    </div>
  );
}

/** Block list pane: add, reorder, hide, duplicate, delete and restore; markup unchanged. */
export function HomeBlockList({
  blocks,
  active,
  selected,
  onSelect,
  onAdd,
  onMove,
  onVisibility,
  onChange,
  onDelete,
}: {
  blocks: HomeBlock[];
  active: HomeBlock[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onAdd: (type: HomeBlock["type"], copy?: HomeBlock) => void;
  onMove: (b: HomeBlock, step: number) => void;
  onVisibility: (b: HomeBlock, removed?: boolean) => void | Promise<void>;
  onChange: (block: HomeBlock) => void;
  onDelete: (b: HomeBlock) => void;
}) {
  const { tx } = useI18n();
  return (
    <>
      <h3 className="text-sm font-semibold">{tx("Blocks")}</h3>
      <select
        aria-label={tx("Add block")}
        className="h-10 w-full rounded-md border border-border bg-background text-sm"
        value=""
        onChange={(e) => e.target.value && onAdd(e.target.value as HomeBlock["type"])}
      >
        <option value="">{tx("+ Add block")}</option>
        {CUSTOM_BLOCKS.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      <SortableContext
        items={active.map((b) => `list:${b.id}`)}
        strategy={verticalListSortingStrategy}
      >
        {active.map((b) => (
          <HomeSortableBlock key={b.id} block={b}>
            <Button
              variant="ghost"
              className="max-w-[calc(100%-2.5rem)] truncate px-1 text-xs"
              aria-pressed={selected === b.id}
              onClick={() => onSelect(b.id)}
            >
              {b.id}
            </Button>
            <div className="flex flex-wrap items-center gap-0.5">
              {[
                [ArrowUp, "Move up", () => onMove(b, -1)],
                [ArrowDown, "Move down", () => onMove(b, 1)],
                [b.visible ? Eye : EyeOff, "Toggle visibility", () => onVisibility(b)],
                [Copy, "Duplicate", () => onAdd(b.type, b)],
                [
                  Trash2,
                  "Delete",
                  () => (b.type === "builtin" ? onVisibility(b, true) : onDelete(b)),
                ],
              ].map(([Icon, label, fn]) => {
                const I = Icon as typeof Eye;
                return (
                  <Button
                    key={String(label)}
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label={`${label} ${b.id}`}
                    title={`${label} ${b.id}`}
                    onClick={fn as () => void}
                  >
                    <I className="size-3.5" />
                  </Button>
                );
              })}
            </div>
          </HomeSortableBlock>
        ))}
      </SortableContext>
      <details>
        <summary className="text-xs font-medium">
          {tx("Removed blocks (")}
          {blocks.filter((b) => b.removed).length})
        </summary>
        {blocks
          .filter((b) => b.removed)
          .map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between text-xs">
              <span>{b.id}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onChange({ ...b, removed: false, visible: true })}
              >
                {tx("Restore")}
              </Button>
            </div>
          ))}
      </details>
      <Button variant="outline" className="w-full" onClick={() => onSelect(null)}>
        {tx("Screen appearance")}
      </Button>
    </>
  );
}
