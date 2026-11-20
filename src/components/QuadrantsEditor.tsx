import { useI18n } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { useDraftGuard } from "@/components/manage/unsaved-context";
import { Plus, Save, Trash2, Undo2, X } from "lucide-react";
import { useRadarStore } from "@/lib/radar-store";
import { RadarChart } from "@/components/RadarChart";
import { useBlips } from "@/lib/radar-geometry";
import type { Category } from "@/lib/radar-types";
import { withLayout } from "@/lib/radar-settings-patch";
import { Button } from "@/components/ui/button";
import { SettingRow, SettingsCard } from "@/components/manage/settings-ui";

const PALETTE = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#06b6d4",
  "#ec4899",
  "#84cc16",
];
const field =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";

/** Edit quadrant names and colours as a draft; Save applies them to the shared radar at once. */
export function QuadrantsEditor() {
  const { tl, tx } = useI18n();
  const { categories, setCategories, items, upsert, settings, setSettings } = useRadarStore();
  const [draft, setDraft] = useState<Category[]>(categories);
  const [size, setSize] = useState(settings.size ?? 100);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const blips = useBlips(items);

  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(categories) || size !== (settings.size ?? 100);
  // Resynchronize from the shared radar only while the draft is clean (or mid-save):
  // another card saving settings must not erase unsaved section edits.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    if (!dirtyRef.current || submitting.current) setDraft(categories);
  }, [categories]);
  useEffect(() => {
    if (!dirtyRef.current || submitting.current) setSize(settings.size ?? 100);
  }, [settings.size]);
  useDraftGuard("radar-structure", dirty && !saving, () => {
    setDraft(categories);
    setSize(settings.size ?? 100);
  });
  const patch = (id: string, p: Partial<Category>) =>
    setDraft((d) => d.map((c) => (c.id === id ? { ...c, ...p } : c)));

  function save() {
    const removed = categories.filter((c) => !draft.some((d) => d.id === c.id));
    const used = removed.filter((c) => items.some((i) => i.quadrant === c.id));
    if (used.length)
      return setMsg({
        ok: false,
        text: tx("Can't remove {v}: it still has technologies. Move them first.", {
          v: used.map((c) => c.name).join(", "),
        }),
      });
    if (draft.some((c) => !c.name.trim()))
      return setMsg({
        ok: false,
        text: "Every section needs an English name.",
      });
    if (submitting.current) return;
    const countChanged = draft.length !== categories.length;
    submitting.current = true;
    setSaving(true);
    setMsg({ ok: true, text: "Saving…" });
    void (async () => {
      try {
        // Sequential and awaited: success is shown only after every write is confirmed.
        const a = await setCategories(draft);
        const b = a && (await setSettings(withLayout(settings, size)));
        if (!a || !b) {
          setMsg({
            ok: false,
            text: a
              ? tx(
                  "Sections saved, but the radar size was not saved — your size change is kept; save again.",
                )
              : tx("Not saved — your changes are kept. See the message."),
          });
          return;
        }
        let failed = 0;
        if (countChanged)
          for (const i of items)
            if (i.pos && !(await upsert({ ...i, pos: undefined }, { source: "layout" }))) failed++;
        setMsg(
          failed
            ? {
                ok: false,
                text:
                  failed === 1
                    ? tx("Saved, but {failed} technology position could not be reset.", { failed })
                    : tx("Saved, but {failed} technology positions could not be reset.", {
                        failed,
                      }),
              }
            : {
                ok: true,
                text: tx("Saved {v} — the radar is updated for everyone.", {
                  v: new Date().toLocaleTimeString(),
                }),
              },
        );
      } finally {
        submitting.current = false;
        setSaving(false);
      }
    })();
  }

  return (
    <div className="space-y-5">
      <SettingsCard
        title={tx("Radar layout")}
        description={tx("Changes show on the radar for everyone after you press Save.")}
        actions={
          <>
            {dirty && (
              <span role="status" className="text-xs text-muted-foreground">
                {tx("Unsaved changes")}
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={!dirty}
              onClick={() => {
                setDraft(categories);
                setSize(settings.size ?? 100);
                setMsg(null);
              }}
              type="button"
            >
              <Undo2 className="size-4" /> {tx("Undo")}
            </Button>
            <Button disabled={!dirty || saving} onClick={save} size="sm">
              <Save className="size-4" /> {tx("Save")}
            </Button>
          </>
        }
      >
        <SettingRow
          label={tx("Number of quadrants")}
          hint={tx("Between 1 and 8.")}
          htmlFor="quadrant-count"
        >
          <input
            id="quadrant-count"
            type="number"
            min={1}
            max={8}
            className={`${field} mt-2`}
            value={draft.length}
            onChange={(e) => {
              const count = Number(e.target.value);
              if (!Number.isInteger(count) || count < 1 || count > 8) return;
              setDraft((current) =>
                count <= current.length
                  ? current.slice(0, count)
                  : [
                      ...current,
                      ...Array.from({ length: count - current.length }, (_, i) => ({
                        id: `cat-${Date.now().toString(36)}-${i}`,
                        name: `Quadrant ${current.length + i + 1}`,
                        color: PALETTE[(current.length + i) % 8],
                      })),
                    ],
              );
            }}
          />
        </SettingRow>
        <SettingRow
          label={tx("Radar size")}
          hint={tx("{size}% of the normal size.", { size })}
          htmlFor="radar-size"
          wide
        >
          <input
            id="radar-size"
            type="range"
            min={60}
            max={150}
            step={5}
            className="w-full accent-primary"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </SettingRow>
        {msg && (
          <p
            role="status"
            className={`py-3 text-sm ${msg.ok ? "text-primary" : "text-destructive"}`}
          >
            {tl(msg.text)}
          </p>
        )}
      </SettingsCard>
      <SettingsCard
        layout="stack"
        title={tx("Sections & colours")}
        description={tx(
          "Name and colour of each quadrant. Deleting a section takes effect on Save.",
        )}
        actions={
          <Button
            variant="outline"
            size="sm"
            disabled={draft.length >= 8}
            onClick={() =>
              setDraft((d) => [
                ...d,
                {
                  id: `cat-${Date.now().toString(36)}`,
                  name: "New section",
                  color: PALETTE[d.length % 8],
                },
              ])
            }
            type="button"
          >
            <Plus className="size-4" /> {tx("Add section")}
          </Button>
        }
      >
        <ul className="space-y-2">
          {draft.map((c, i) => (
            <li key={c.id} className="grid items-center gap-2 sm:grid-cols-[auto_1fr_auto_auto]">
              <div className="flex items-center gap-1">
                <input
                  type="color"
                  aria-label={tx("Colour")}
                  className="h-9 w-11 cursor-pointer rounded border border-border bg-transparent"
                  value={c.color ?? PALETTE[i % 8]}
                  onChange={(e) => patch(c.id, { color: e.target.value })}
                />
                {c.color && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tx("Remove colour")}
                    title={tx("No colour")}
                    onClick={() => patch(c.id, { color: undefined })}
                    type="button"
                  >
                    <X className="size-3.5" />
                  </Button>
                )}
              </div>
              <input
                className={field}
                aria-label={tx("English")}
                value={c.name}
                onChange={(e) => patch(c.id, { name: e.target.value })}
              />
              <span className="text-center text-xs text-muted-foreground">
                {items.filter((it) => it.quadrant === c.id).length} {"items"}
              </span>
              <Button
                variant="destructive"
                size="icon-sm"
                disabled={draft.length <= 1}
                onClick={() => setDraft((d) => d.filter((x) => x.id !== c.id))}
                aria-label={tx("Delete section")}
                type="button"
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      </SettingsCard>
      <SettingsCard
        layout="stack"
        title={tx("Saved radar")}
        description={tx("How the radar looks with the saved settings.")}
      >
        <div className="mx-auto max-w-xl">
          <RadarChart blips={blips} onSelect={() => {}} />
        </div>
      </SettingsCard>
    </div>
  );
}
