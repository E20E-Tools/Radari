import { DangerZone, SettingRow, SettingsCard } from "@/components/manage/settings-ui";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { buildBackup, verifyBackup } from "@/lib/data-safety";
import { confirmDestructive, previewReplace, previewText } from "@/lib/radar-replace";
import { Download, Upload } from "lucide-react";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import type { Category, RadarItem, RadarSettings } from "@/lib/radar-types";
import { formatDateTime } from "@/lib/format-date";

const README = {
  en: {
    about:
      "EA Radar full backup. Restore it from Admin > Radar settings > Backup & transfer > Restore from file. Restoring REPLACES all current data.",
    settings:
      "Radar name (title), logo (image data), radar size in % (size) and other display options.",
    categories:
      "The quadrants, in display order. Each has id (used by technologies), English/Arabic name and optional colour (hex).",
    items:
      "Every technology: id, name, quadrant (must match a category id), ring (adopt | trial | assess | hold), status, tags, fixed label (badge), description, rationale, history (dated ring changes with notes) and pos (hand-dragged position, empty = automatic).",
  },
  ar: {
    about:
      "EA Radar full backup. Restore it from Admin > Radar settings > Backup & transfer > Restore from file. Restoring REPLACES all current data.",
    settings:
      "Radar name (title), logo (image data), radar size in % (size) and other display options.",
    categories:
      "The quadrants, in display order. Each has id (used by technologies), English/Arabic name and optional colour (hex).",
    items:
      "Every technology: id, name, quadrant (must match a category id), ring (adopt | trial | assess | hold), status, tags, fixed label (badge), description, rationale, history (dated ring changes with notes) and pos (hand-dragged position, empty = automatic).",
  },
};

export function BackupSection() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const { items, storedItems, categories, settings, replaceAll, restoreSnapshot } = useRadarStore();
  const [snaps, setSnaps] = useState<
    { id: string; created_at: string; operation: string; item_count: number }[]
  >([]);
  const loadSnaps = async () => {
    const { data } = await supabase
      .from("radar_snapshots")
      .select("id,created_at,operation,item_count")
      .order("created_at", { ascending: false })
      .limit(10);
    setSnaps(data ?? []);
  };
  useEffect(() => {
    void loadSnaps();
  }, []);
  const rollback = async (s: { id: string; created_at: string }) => {
    const { data } = await supabase
      .from("radar_snapshots")
      .select("items,categories")
      .eq("id", s.id)
      .single();
    if (!data) return;
    const p = previewReplace(
      items,
      data.items as unknown as RadarItem[],
      categories,
      (data.categories as unknown as Category[] | null) ?? categories,
    );
    if (
      !confirmDestructive("restore_snapshot", p, await confirm(previewText(p)), () =>
        window.prompt(tx("Type exactly: {v}", { v: "restore_snapshot" })),
      )
    )
      return;
    const r = await restoreSnapshot(s.id);
    setMsg(r ? "Snapshot restored." : "Restore failed — nothing was changed.");
    void loadSnaps();
  };
  const { tx } = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");

  const exportBackup = async () => {
    const backup = await buildBackup(settings, categories, storedItems ?? items, README);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ea-radar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg("Backup downloaded.");
  };

  const importBackup = async (file: File) => {
    setMsg("");
    try {
      const check = await verifyBackup(await file.text());
      if (!check.ok) {
        setMsg("File refused: " + check.error);
        return;
      }
      const parsed = check.backup;
      if (
        check.warnings.length &&
        !(await confirm(
          "Backup verification warnings:\n" +
            check.warnings.join("\n") +
            "\n\nNothing has changed yet. Continuing opens a replacement preview, followed by typed confirmation. Restoring replaces current technologies, quadrants and radar settings.\nContinue to the preview?",
        ))
      )
        return;
      const p = previewReplace(
        items,
        parsed.items as RadarItem[],
        categories,
        parsed.categories as Category[],
      );
      if (
        !confirmDestructive("restore_backup", p, await confirm(previewText(p)), () =>
          window.prompt(tx("Type exactly: {v}", { v: "restore_backup" })),
        )
      )
        return;
      const r = await replaceAll(parsed.items as RadarItem[], {
        operation: "restore_backup",
        categories: parsed.categories as Category[],
        settings: parsed.settings as RadarSettings,
      });
      void loadSnaps();
      if (!r) return setMsg("Restore failed — nothing was changed.");
      setMsg("Backup restored successfully.");
    } catch {
      setMsg("Could not read the file.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-6">
      {confirmationDialog}
      <SettingsCard
        title={tx("Backup & transfer")}
        description={tx(
          "Download a full copy of the radar (name, logo, quadrants, colours, technologies and positions) as one file.",
        )}
      >
        <SettingRow label={tx("Download backup")} hint={tx("Safe: reads data only.")}>
          <Button variant="default" size="default" onClick={exportBackup} type="button">
            <Download className="size-4" /> {tx("Download backup")}
          </Button>
        </SettingRow>
      </SettingsCard>
      <DangerZone
        description={tx(
          "Restoring replaces the current radar. A snapshot is taken first and you are asked to confirm.",
        )}
      >
        <SettingRow
          label={tx("Restore from file")}
          hint={tx("Replace the radar with a downloaded backup.")}
        >
          <Button
            variant="destructive"
            size="sm"
            onClick={() => fileRef.current?.click()}
            type="button"
          >
            <Upload className="size-4" /> {tx("Restore from file")}
          </Button>
        </SettingRow>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importBackup(f);
          }}
        />
        <p role="status" aria-atomic="true" className="text-sm text-muted-foreground">
          {msg}
        </p>
        {snaps.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-foreground">
              {tx("Automatic snapshots before each replace")}
            </h4>
            <ul className="mt-2 grid gap-1 text-sm">
              {snaps.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5"
                >
                  <span className="text-muted-foreground">
                    {formatDateTime(s.created_at)} · {s.operation} · {s.item_count} {"technologies"}
                  </span>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => void rollback(s)}
                    type="button"
                  >
                    {tx("Restore")}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DangerZone>
    </div>
  );
}
