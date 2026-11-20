import { useCallback, useEffect, useState } from "react";
import { Camera, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/use-confirm-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { planDemoImport } from "@/lib/demo-import";
import { toImportOutcome } from "@/lib/import-report";
import { withTimeout } from "@/lib/mutation";
import { SettingRow, SettingsCard, SettingsSubheading } from "@/components/manage/settings-ui";
import { asJson, typedRpc } from "@/lib/typed-rpc";

type Snapshot = { id: string; created_at: string; note: string; item_count: number };

function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Admin-only: save the current radar as a reusable demo copy, download it, or import one back. */
export function DemoDataSection() {
  const { tx } = useI18n();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const { items, refresh } = useRadarStore();
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("demo_snapshots")
      .select("id, created_at, note, item_count")
      .order("created_at", { ascending: false })
      .limit(10);
    setSnapshots(data ?? []);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const capture = async () => {
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("demo_snapshot_capture", { _note: note.trim() });
    setBusy(false);
    if (error) return setMessage("Could not save the demo copy.");
    setNote("");
    setMessage("Demo copy saved.");
    void load();
  };

  const download = async (s: Snapshot) => {
    const { data, error } = await supabase
      .from("demo_snapshots")
      .select("data")
      .eq("id", s.id)
      .single();
    if (error || !data) return setMessage("Could not download.");
    downloadJson(data.data, `radar-demo-data-${s.created_at.slice(0, 10)}.json`);
  };

  const importDemo = async (s: Snapshot) => {
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await supabase
        .from("demo_snapshots")
        .select("data")
        .eq("id", s.id)
        .single();
      if (error || !data) {
        setMessage("Could not load the demo copy.");
        return;
      }
      const plan = planDemoImport(data.data, items);
      if (!plan.ok) {
        setMessage(plan.error);
        return;
      }
      const summary = tx(
        "This will merge {length} technologies into the radar: {adds} new and {updates} updates to existing ones. Nothing is deleted, and a restorable copy is saved first.",
        { length: plan.upserts.length, adds: plan.adds, updates: plan.updates },
      );
      const ok = await confirm(summary);
      if (!ok) return;
      const r = await withTimeout(
        typedRpc(supabase, "radar_import_batch", {
          _mode: "merge",
          _items: asJson(plan.upserts),
          _reason: "Demo data import",
        }),
        30000,
      );
      const outcome = toImportOutcome(r.data, r.error);
      if (!outcome.ok) {
        setMessage(
          "Import failed — nothing was changed." + (outcome.message ? ` ${outcome.message}` : ""),
        );
        return;
      }
      await refresh();
      setMessage(
        `Imported: ${outcome.adds} added, ${outcome.updates} updated, ${outcome.skipped} skipped.`,
      );
    } catch {
      setMessage("Import failed — nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  const fmt = (d: string) =>
    new Date(d).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });

  return (
    <SettingsCard
      layout="stack"
      title={tx("Demo data")}
      description={tx(
        "A full copy of today's radar to reuse as an example. Accounts and security settings are left out.",
      )}
    >
      <SettingRow
        label={tx("Save a demo copy")}
        hint={tx(
          "Technologies with all details, categories, settings, owners, reviews and relations. The radar is not changed.",
        )}
        htmlFor="demo-note"
        wide
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="demo-note"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            placeholder={tx("Optional note")}
            aria-label={tx("Demo copy note")}
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm"
          />
          <Button size="sm" onClick={capture} disabled={busy}>
            <Camera /> {tx("Save current data as demo")}
          </Button>
        </div>
      </SettingRow>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {message}
      </p>
      <SettingsSubheading>{tx("Saved copies")}</SettingsSubheading>
      <p className="text-xs text-muted-foreground">
        {tx(
          "Importing merges a copy's technologies into the current radar without deleting anything.",
        )}
      </p>
      <ul className="divide-y divide-border rounded-lg border border-border px-3">
        {snapshots.length === 0 && (
          <li className="py-3 text-sm text-muted-foreground">{tx("No demo copies saved yet.")}</li>
        )}
        {snapshots.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span className="text-sm">
              <span className="font-medium">{fmt(s.created_at)}</span>
              <span className="text-muted-foreground">
                {" · "}
                {s.item_count} {"technologies"}
                {s.note ? ` · ${s.note}` : ""}
              </span>
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => download(s)} disabled={busy}>
                <Download /> {tx("Download file")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => importDemo(s)} disabled={busy}>
                <Upload /> {tx("Import into radar")}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {confirmationDialog}
    </SettingsCard>
  );
}
