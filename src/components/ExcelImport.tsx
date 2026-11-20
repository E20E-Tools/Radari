import { useConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useRef, useState } from "react";
import { Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { confirmDestructive, previewReplace, previewText } from "@/lib/radar-replace";
import {
  checkFileSize,
  checkRowCount,
  errorReportCsv,
  planImport,
  sanitizeItems,
  type ImportMode,
} from "@/lib/data-safety";
import { useRadarStore } from "@/lib/radar-store";
import { supabase } from "@/integrations/supabase/client";
import { toImportOutcome } from "@/lib/import-report";
import { withTimeout } from "@/lib/mutation";
import {
  RING_LABELS,
  STATUS_LABELS,
  buildTemplateRows,
  remapRows,
  rowsToItems,
  unmappedHeaders,
  type ImportResult,
} from "@/lib/radar-import";
import { SettingRow, SettingsCard } from "@/components/manage/settings-ui";
import { asJson, typedRpc } from "@/lib/typed-rpc";
import { ImportColumnMapper } from "@/components/ai-tools/ImportColumnMapper";

/** SheetJS is loaded only when an admin actually touches a spreadsheet. */
async function loadXLSX() {
  const mod = await import("xlsx");
  return (mod.default ?? mod) as typeof import("xlsx");
}

export function ExcelImport() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const fileInput = useRef<HTMLInputElement>(null);
  const { tx, tl } = useI18n();
  const { items, categories, replaceAll, settings, refresh } = useRadarStore();
  const applying = useRef(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ImportMode>("add");
  const [done, setDone] = useState<string | null>(null);
  const [builtAt, setBuiltAt] = useState<string | null>(null);
  /** Raw sheet rows kept so an AI column mapping can re-read them without re-uploading. */
  const [rawRows, setRawRows] = useState<Record<string, unknown>[] | null>(null);
  const unmapped = rawRows ? unmappedHeaders(Object.keys(rawRows[0] ?? {})) : [];
  const parseRows = (rows: Record<string, unknown>[]) => {
    const parsed = rowsToItems(rows, {
      categories,
      ringLabels: RING_LABELS,
      statusLabels: STATUS_LABELS,
      existing: items,
      matchExisting: true,
    });
    const clean = sanitizeItems(parsed.items);
    setResult({
      ...parsed,
      items: clean.items,
      problems: [...parsed.problems, ...clean.problems],
    });
  };

  const reset = () => {
    setResult(null);
    setFileName("");
    setError(null);
    setRawRows(null);
  };

  const downloadTemplate = async () => {
    setBusy(true);
    setError(null);
    try {
      const XLSX = await loadXLSX();
      const { examples, guide, values, currentRows } = buildTemplateRows(categories, items);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(examples), "Radar");
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          categories.map((c) => ({
            id: c.id,
            name: c.name,
            color: c.color ?? "",
          })),
        ),
        "Categories",
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([
          { setting: "quadrantCount", value: categories.length },
          { setting: "radarSize (%)", value: settings.size ?? 100 },
          ...categories.map((c) => ({ setting: `color: ${c.name}`, value: c.color ?? "" })),
        ]),
        "Settings",
      );
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(values), "Values");
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(currentRows.length ? currentRows : examples),
        "Current",
      );
      const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet([
          ...guide.map((g) => ({ guide: g.en })),
          { guide: tx("Built from live data: {stamp} UTC", { stamp }) },
        ]),
        "Guide",
      );
      setBuiltAt(stamp);
      const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
      const url = URL.createObjectURL(
        new Blob([out], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "radar-template.xlsx";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Could not build the template file.");
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setResult(null);
    setFileName(file.name);
    setDone(null);
    const tooBig = checkFileSize(file.size);
    if (tooBig) {
      setError(tooBig);
      setBusy(false);
      return;
    }
    try {
      const XLSX = await loadXLSX();
      const wb = file.name.toLowerCase().endsWith(".csv")
        ? XLSX.read(await file.text(), { type: "string" })
        : XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheetName = wb.SheetNames.includes("Radar") ? "Radar" : (wb.SheetNames[0] ?? "");
      const sheet = wb.Sheets[sheetName];
      if (!sheet) throw new Error("The file has no data sheet.");
      // Check the declared dimensions before materializing rows, so an oversized
      // worksheet is refused without parsing every cell.
      const ref = sheet["!ref"];
      if (ref) {
        const range = XLSX.utils.decode_range(ref);
        const declaredRows = range.e.r - range.s.r; // header row excluded
        const tooBig = checkRowCount(declaredRows);
        if (tooBig) throw new Error(tooBig);
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      if (!rows.length) throw new Error("The file has no rows.");
      const tooMany = checkRowCount(rows.length);
      if (tooMany) throw new Error(tooMany);
      setRawRows(rows);
      parseRows(rows);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not read that file.");
    } finally {
      setBusy(false);
    }
  };

  const plan = result && mode !== "replace" ? planImport(items, result.items, mode) : null;
  const apply = async () => {
    if (!result?.items.length || applying.current) return;
    applying.current = true;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      if (mode === "replace") {
        const p = previewReplace(items, result.items, categories, categories);
        if (
          !confirmDestructive("import_replace", p, await confirm(previewText(p)), () =>
            window.prompt(tx("Type exactly: {v}", { v: "import_replace" })),
          )
        )
          return;
        const r = await replaceAll(result.items, { operation: "import_replace" });
        if (!r) return setError("Replace failed — nothing was changed.");
        setDone(`Replaced: ${r.items} technologies`);
      } else if (plan) {
        const tooMany = checkRowCount(plan.upserts.length, mode);
        if (tooMany) {
          setError(tx("{tooMany} — use Replace mode or split the file.", { tooMany }));
          return;
        }
        const { data, error: err } = await withTimeout(
          typedRpc(supabase, "radar_import_batch", {
            _mode: mode,
            _items: asJson(plan.upserts),
            _reason: "Spreadsheet import",
          }),
          30000,
        );
        const r = toImportOutcome(data, err);
        if (!r.ok) {
          const rows = r.failed
            .map((f) => `${tl("Row")} ${f.row} (${f.name ?? f.id ?? "?"}): ${f.error}`)
            .join("\n");
          setError(
            tx("Import failed — nothing was changed. {n} of {total} rows have errors:", {
              n: r.failed.length,
              total: r.total,
            }) + (rows ? "\n" + rows : ` ${r.message}`),
          );
          return;
        }
        await refresh();
        setDone(
          tx(
            "Fully applied: added {adds}, updated {updates}, skipped {skipped}. Previous version saved.",
            { adds: r.adds, updates: r.updates, skipped: r.skipped },
          ),
        );
      }
      setResult(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import could not be confirmed.");
    } finally {
      applying.current = false;
      setBusy(false);
    }
  };
  const downloadErrors = () => {
    if (!result) return;
    const url = URL.createObjectURL(
      new Blob([errorReportCsv(result.problems)], { type: "text/csv" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "import-errors.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const modes: [ImportMode, string][] = [
    ["add", "Add new only"],
    ["update", "Update matched only"],
    ["merge", "Merge (add + update)"],
    ["replace", "Full replace (deletes the rest)"],
  ];

  return (
    <SettingsCard
      title={tx("Import from Excel")}
      description={tx(
        "Add or replace technologies from a spreadsheet. You see a preview before anything changes.",
      )}
    >
      {confirmationDialog}
      <SettingRow
        label={tx("Template")}
        hint={tx(
          "Built from the latest data on every download: {length} technologies, {length2} categories, plus allowed values and current technologies.{v}",
          {
            length: items.length,
            length2: categories.length,
            v: builtAt ? ` Last built: ${builtAt} UTC.` : "",
          },
        )}
      >
        <Button
          variant="outline"
          size="sm"
          onClick={downloadTemplate}
          disabled={busy}
          type="button"
        >
          <Download className="size-4" />
          {tx("Download template")}
        </Button>
      </SettingRow>
      <SettingRow
        label={tx("Upload a filled template")}
        hint={tx("Every template column is read; a blank optional cell keeps the current value.")}
      >
        <div className="flex flex-wrap items-center gap-3">
          {busy && (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> {tx("Reading…")}
            </span>
          )}
          {fileName && !busy && !error && (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <FileSpreadsheet className="size-4" /> {fileName}
            </span>
          )}
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            <Upload className="size-4" />
            {tx("Upload Excel")}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            aria-label={tx("Upload Excel")}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.target.value = "";
            }}
          />
        </div>
      </SettingRow>

      {error && (
        <p role="alert" className="mt-3 whitespace-pre-line text-sm text-destructive">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="mt-3 text-sm text-foreground">
          {done}
        </p>
      )}

      {rawRows && unmapped.length > 0 && (
        <div className="mt-3">
          <ImportColumnMapper
            headers={Object.keys(rawRows[0] ?? {})}
            unmapped={unmapped}
            sample={rawRows.slice(0, 3)}
            onMapped={(mapping) => {
              const next = remapRows(rawRows, mapping);
              setRawRows(next);
              parseRows(next);
            }}
          />
        </div>
      )}
      {result && (
        <div className="mt-3 rounded-lg border border-border bg-background/60 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-foreground">
              {tx("{length} technologies ready from {rows} rows", {
                length: result.items.length,
                rows: result.rows,
              })}
            </p>
            <select
              aria-label={tx("Import mode")}
              value={mode}
              disabled={busy}
              onChange={(e) => setMode(e.target.value as ImportMode)}
              className="rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground"
            >
              {modes.map(([m, l]) => (
                <option key={m} value={m}>
                  {tl(l)}
                </option>
              ))}
            </select>
            <Button
              variant={mode === "replace" ? "destructive" : "default"}
              size="sm"
              onClick={() => void apply()}
              disabled={
                busy || !result.items.length || (plan !== null && plan.upserts.length === 0)
              }
              type="button"
            >
              {tx("Apply")}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={reset}
              disabled={busy}
              aria-label={t_close()}
              type="button"
              className="ms-auto"
            >
              <X className="size-4" />
            </Button>
          </div>
          {plan && (
            <p className="mt-2 text-xs text-muted-foreground">
              {tx("Preview: add {adds} · update {updates} · skip {skipped} · delete 0", {
                adds: plan.adds,
                updates: plan.updates,
                skipped: plan.skipped,
              })}
            </p>
          )}
          {result.problems.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={downloadErrors}
              type="button"
              className="mt-2"
            >
              {tx("Download error report ({length})", { length: result.problems.length })}
            </Button>
          )}
          {result.problems.length > 0 && (
            <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-xs text-muted-foreground">
              {result.problems.slice(0, 20).map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </SettingsCard>
  );
}

const t_close = () => "Cancel";
