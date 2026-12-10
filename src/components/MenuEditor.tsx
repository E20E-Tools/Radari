import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useUnsavedForm } from "@/components/manage/unsaved-context";
import { ArrowDown, ArrowUp, FolderPlus, Plus, RotateCcw, Save, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { useFeatures } from "@/lib/feature-provider";
import {
  DEFAULT_MENU,
  MENU_PAGES,
  MENU_ROLES,
  MENU_LIMITS,
  visibleMenu,
  relocateMenuEntry,
  stripRemovedPages,
  validateMenu,
  type MenuEntry,
  type MenuRole,
} from "@/lib/nav-menu";
import {
  DangerZone,
  SettingRow,
  SettingsCard,
  SettingsToolbar,
  settingsInput,
} from "@/components/manage/settings-ui";

const field =
  "w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground outline-none focus:border-ring";
const ROLE_NAMES: Record<MenuRole, [string, string]> = {
  guest: ["Guests", "Guests"],
  viewer: ["Viewers", "Viewers"],
  editor: ["Editors", "Editors"],
  admin: ["Admins", "Admins"],
};
const newId = () => `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const newLink = (): MenuEntry => ({
  id: newId(),
  kind: "page",
  to: "/history",
  labelEn: "History",
  roles: [...MENU_ROLES],
});

function menuReview(entries: MenuEntry[], prefix = ""): string {
  return entries
    .flatMap((entry) => [
      `${prefix}${entry.labelEn}${entry.to ? ` · ${entry.to}` : ""} (${entry.roles.join(", ")})`,
      ...(entry.children?.length ? [menuReview(entry.children, `${prefix}  `)] : []),
    ])
    .join("\n");
}

function move<T>(list: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  const current = next[i];
  const target = next[j];
  if (current === undefined || target === undefined) return list;
  [next[i], next[j]] = [target, current];
  return next;
}

/** Admin editor for the top menu: rename, reorder, add, delete and choose who sees each entry. */
export function MenuEditor() {
  const { tx, tl } = useI18n();
  const { settings, setSettings } = useRadarStore();
  const features = useFeatures();
  // Retired pages are dropped for editing exactly as the header drops them at render,
  // so a saved menu that still lists them stays editable instead of falling back to the default.
  const stripped = settings.navMenu ? stripRemovedPages(settings.navMenu) : undefined;
  const saved = stripped && !validateMenu(stripped) ? stripped : DEFAULT_MENU;
  const [draft, setDraft] = useState<MenuEntry[]>(saved);
  const [previewRole, setPreviewRole] = useState<MenuRole>("admin");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setDraft(saved), [settings.navMenu]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const { confirm, confirmationDialog } = useConfirmDialog();

  const update = (id: string, fn: (e: MenuEntry) => MenuEntry | null) =>
    setDraft((d) =>
      d.flatMap((e) => {
        if (e.id === id) {
          const r = fn(e);
          return r ? [r] : [];
        }
        if (e.children)
          return [
            {
              ...e,
              children: e.children.flatMap((c) => {
                if (c.id !== id) return [c];
                const r = fn(c);
                return r ? [r] : [];
              }),
            },
          ];
        return [e];
      }),
    );

  function row(e: MenuEntry, i: number, siblings: number, parent?: MenuEntry) {
    const shift = (d: number) =>
      parent
        ? update(parent.id, (p) => ({ ...p, children: move(p.children ?? [], i, d) }))
        : setDraft((list) => move(list, i, d));
    return (
      <li key={e.id} className="rounded-lg border border-border bg-background/50 p-3">
        <div className="grid gap-2 md:grid-cols-[8rem_1fr_1.3fr_auto] md:items-center">
          <select
            className={field}
            aria-label={tx("Type")}
            value={e.kind}
            onChange={(ev) => {
              const kind = ev.target.value as MenuEntry["kind"];
              update(e.id, (x) => ({
                ...x,
                kind,
                to: kind === "page" ? (x.to ?? "/") : undefined,
                url: kind === "external" ? (x.url ?? "https://") : undefined,
                children: kind === "group" ? (x.children ?? [newLink()]) : undefined,
              }));
            }}
          >
            <option value="page">{tx("Site page")}</option>
            <option value="external">{tx("External link")}</option>
            {!parent && <option value="group">{tx("Group")}</option>}
          </select>
          <input
            className={field}
            aria-label={tx("Menu name")}
            placeholder={tx("English")}
            value={e.labelEn}
            onChange={(ev) => update(e.id, (x) => ({ ...x, labelEn: ev.target.value }))}
          />
          {e.kind === "page" ? (
            <select
              className={field}
              aria-label={tx("Page")}
              value={e.to}
              onChange={(ev) => update(e.id, (x) => ({ ...x, to: ev.target.value }))}
            >
              {MENU_PAGES.map((p) => (
                <option key={p.to} value={p.to}>
                  {p.en}
                  {features.pathAllowed(p.to) ? "" : tx(" — unavailable")}
                </option>
              ))}
            </select>
          ) : e.kind === "external" ? (
            <input
              className={field}
              dir="ltr"
              type="url"
              aria-label={tx("Link address")}
              value={e.url ?? ""}
              onChange={(ev) => update(e.id, (x) => ({ ...x, url: ev.target.value }))}
            />
          ) : (
            <span className="text-xs text-muted-foreground">
              {`${e.children?.length ?? 0} links`}
            </span>
          )}
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={i === 0}
              onClick={() => shift(-1)}
              aria-label={tx("Move up")}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={i === siblings - 1}
              onClick={() => shift(1)}
              aria-label={tx("Move down")}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="icon-sm"
              onClick={() => update(e.id, () => null)}
              aria-label={tx("Delete")}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
        {e.kind !== "group" && (
          <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {tx("Location")}
            <select
              className={field}
              aria-label={tx("Location of {labelEn}", { labelEn: e.labelEn })}
              value={parent?.id ?? "top"}
              onChange={(ev) =>
                setDraft((d) =>
                  relocateMenuEntry(d, e.id, ev.target.value === "top" ? null : ev.target.value),
                )
              }
            >
              <option value="top">{tx("Top level")}</option>
              {draft
                .filter((x) => x.kind === "group")
                .map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.labelEn}
                  </option>
                ))}
            </select>
          </label>
        )}
        <fieldset className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <legend className="sr-only">{tx("Who sees it")}</legend>
          <span>{tx("Visible to:")}</span>
          {MENU_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-1">
              <input
                type="checkbox"
                className="accent-primary"
                checked={e.roles.includes(r)}
                onChange={(ev) =>
                  update(e.id, (x) => ({
                    ...x,
                    roles: ev.target.checked ? [...x.roles, r] : x.roles.filter((y) => y !== r),
                  }))
                }
              />
              {ROLE_NAMES[r]?.[0] ?? ""}
            </label>
          ))}
        </fieldset>
        {e.kind === "group" && (
          <div className="mt-3 border-s-2 border-border ps-3">
            <ul className="space-y-2">
              {(e.children ?? []).map((c, ci) => row(c, ci, e.children?.length ?? 0, e))}
            </ul>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              disabled={(e.children?.length ?? 0) >= MENU_LIMITS.children || busy}
              onClick={() =>
                update(e.id, (x) => ({ ...x, children: [...(x.children ?? []), newLink()] }))
              }
            >
              <Plus /> {tx("Add link to group")}
            </Button>
          </div>
        )}
      </li>
    );
  }

  async function save(): Promise<boolean> {
    if (busy) return false;
    const err = validateMenu(draft);
    if (err) {
      setMsg({ ok: false, text: err });
      toast.error(err);
      return false;
    }
    setBusy(true);
    setMsg(null);
    try {
      const ok = await setSettings({ ...settings, navMenu: draft });
      if (ok) toast.success(tx("Saved — the menu is updated."));
      else toast.error(tx("Not saved — try again."));
      return ok;
    } catch {
      toast.error(tx("Not saved — try again."));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const discard = () => {
    setDraft(saved);
    setMsg(null);
  };
  const managed = useUnsavedForm("navigation", {
    dirty,
    busy,
    save,
    discard,
    changes: dirty
      ? [
          {
            id: "menu",
            label: "Top menu",
            before: menuReview(saved),
            after: menuReview(draft),
            undo: discard,
          },
        ]
      : [],
  });

  return (
    <div className="space-y-5">
      {confirmationDialog}
      <SettingsCard
        layout="stack"
        title={tx("Top menu")}
        description={tx(
          "Menu visibility never grants page access. Settings stays available to admins.",
        )}
      >
        <SettingsToolbar label={tx("Menu tools")}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={draft.length >= MENU_LIMITS.top || busy}
            onClick={() => setDraft((d) => [...d, newLink()])}
          >
            <Plus /> {tx("Add link")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={draft.length >= MENU_LIMITS.top || busy}
            onClick={() =>
              setDraft((d) => [
                ...d,
                {
                  id: newId(),
                  kind: "group",
                  labelEn: "New group",
                  roles: [...MENU_ROLES],
                  children: [newLink()],
                },
              ])
            }
          >
            <FolderPlus /> {tx("Add group")}
          </Button>
          <span className="ms-auto flex flex-wrap gap-2">
            {!managed && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!dirty || busy}
                  onClick={() => {
                    setDraft(saved);
                    setMsg(null);
                  }}
                >
                  <Undo2 /> {tx("Undo")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!dirty || busy}
                  onClick={() => void save()}
                >
                  <Save /> {tx("Save")}
                </Button>
              </>
            )}
          </span>
        </SettingsToolbar>
        <ul className="space-y-2">{draft.map((e, i) => row(e, i, draft.length))}</ul>
        {dirty && !managed && (
          <p className="mt-2 text-xs text-muted-foreground">{tx("Unsaved changes")}</p>
        )}
        {msg && (
          <p
            role="status"
            className={`mt-2 text-sm ${msg.ok ? "text-primary" : "text-destructive"}`}
          >
            {tl(msg.text)}
          </p>
        )}
      </SettingsCard>
      <SettingsCard
        title={tx("Menu preview")}
        description={tx("What each role sees with the current draft.")}
      >
        <SettingRow label={tx("Preview as")} htmlFor="menu-preview-role">
          <select
            id="menu-preview-role"
            className={`${settingsInput} w-40`}
            aria-label={tx("Preview role")}
            value={previewRole}
            onChange={(e) => setPreviewRole(e.target.value as MenuRole)}
          >
            {MENU_ROLES.map((r) => (
              <option key={r} value={r}>
                {tl(ROLE_NAMES[r][0])}
              </option>
            ))}
          </select>
        </SettingRow>
        <div className="pt-3">
          <ul className="mt-3 flex flex-wrap gap-4 text-sm">
            {visibleMenu(
              validateMenu(draft) ? undefined : draft,
              previewRole,
              false,
              features.flags,
            ).map((e) => (
              <li key={e.id}>
                <span className="font-medium">{e.labelEn}</span>
                {e.kind === "group" && (
                  <ul className="mt-1 space-y-1 text-muted-foreground">
                    {e.children?.map((c) => (
                      <li key={c.id}>{c.labelEn}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {previewRole === "admin" && <li className="font-medium">{tx("Settings")}</li>}
          </ul>
          {validateMenu(draft) && (
            <p role="status" className="mt-2 text-sm text-destructive">
              {validateMenu(draft)}
            </p>
          )}
        </div>
      </SettingsCard>
      <DangerZone>
        <SettingRow
          label={tx("Reset to default menu")}
          hint={tx("Replaces the draft; nothing changes until you save.")}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || JSON.stringify(draft) === JSON.stringify(DEFAULT_MENU)}
            onClick={async () => {
              if (
                await confirm(
                  tx(
                    "Replace your menu draft with the default menu? Nothing changes until you press Save.",
                  ),
                  { title: tx("Reset to default"), confirmLabel: tx("Reset"), reversible: true },
                )
              )
                setDraft(DEFAULT_MENU);
            }}
          >
            <RotateCcw /> {tx("Reset to default")}
          </Button>
        </SettingRow>
      </DangerZone>
    </div>
  );
}
