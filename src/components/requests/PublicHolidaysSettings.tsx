import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, Download, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ConfirmDialogView";
import { SettingsCard, settingsInput } from "@/components/manage/settings-ui";
import { formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { removePublicHoliday, savePublicHoliday } from "@/lib/request-sla.functions";
import { riyadhDay, type PublicHoliday } from "@/lib/request-sla";
import {
  groupHolidays,
  holidayCoverage,
  holidaysToCsv,
  parseHolidayCsv,
  type HolidayCsvResult,
} from "@/lib/public-holidays";
import { requestSlaQueryKey, useRequestSla } from "./use-request-sla";

/**
 * Settings → Requests: official public holidays. They are skipped when counting working days for
 * response-time targets and for the monthly "first working day" notices.
 */
export function PublicHolidaysSettings() {
  const { tx } = useI18n();
  const sla = useRequestSla();
  const qc = useQueryClient();
  const save = useServerFn(savePublicHoliday);
  const remove = useServerFn(removePublicHoliday);
  const [day, setDay] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PublicHoliday | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [csv, setCsv] = useState<(HolidayCsvResult & { file: string }) | null>(null);
  const [importing, setImporting] = useState(false);
  const holidays = useMemo(() => sla?.holidays ?? [], [sla]);
  const today = new Date(riyadhDay(Date.now()) * 86_400_000).toISOString().slice(0, 10);
  const upcoming = holidays.filter((h) => h.day >= today);
  const past = holidays.filter((h) => h.day < today);
  const coverage = holidayCoverage(holidays, today);
  if (!sla) return null;

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([holidaysToCsv(holidays)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "public-holidays.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  const pickCsv = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 100_000) {
      toast.error(tx("That file is too large for a holiday list."));
      return;
    }
    setCsv({ ...parseHolidayCsv(await file.text()), file: file.name });
  };
  const runImport = async () => {
    if (!csv?.rows.length) return setCsv(null);
    setImporting(true);
    let next = null;
    let failed = 0;
    for (const h of csv.rows) {
      try {
        next = await save({ data: { day: h.day, name: h.name } });
      } catch {
        failed++;
      }
    }
    if (next) qc.setQueryData(requestSlaQueryKey, next);
    setImporting(false);
    setCsv(null);
    if (failed) toast.error(tx("{n} holidays couldn't be saved.", { n: failed }));
    else toast.success(tx("{n} holidays imported.", { n: csv.rows.length }));
  };

  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(day) && name.trim().length > 0 && name.trim().length <= 80;
  const add = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      const next = await save({ data: { day, name: name.trim() } });
      qc.setQueryData(requestSlaQueryKey, next);
      toast.success(tx("Holiday saved."));
      setDay("");
    } catch {
      toast.error(tx("Couldn't save the holiday."));
    } finally {
      setBusy(false);
    }
  };
  const confirmRemove = async () => {
    if (!pending) return;
    try {
      const next = await remove({ data: { day: pending.day } });
      qc.setQueryData(requestSlaQueryKey, next);
      toast.success(tx("Holiday removed."));
      setPending(null);
    } catch {
      toast.error(tx("Couldn't remove the holiday."));
    }
  };

  const list = (rows: PublicHoliday[]) => (
    <ul className="divide-y divide-border rounded-md border border-border">
      {groupHolidays(rows).map((g) => (
        <li key={g.days[0]?.day} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <span className="min-w-0 flex-1 text-sm font-medium text-foreground">{g.name}</span>
          <span className="flex flex-wrap items-center gap-1">
            {g.days.map((h) => (
              <span
                key={h.day}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 py-0.5 pl-2 pr-0.5 text-xs text-foreground"
              >
                <time dateTime={h.day}>{formatDate(`${h.day}T12:00:00`)}</time>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  aria-label={tx("Remove {name} on {date}", {
                    name: h.name,
                    date: formatDate(`${h.day}T12:00:00`),
                  })}
                  onClick={() => setPending(h)}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <SettingsCard
      id="public-holidays"
      title={tx("Public holidays")}
      description={tx(
        "Official holidays are not working days. Response-time targets and the monthly notices skip them. Eid dates follow the official announcement; adjust them here if they change.",
      )}
    >
      {coverage.short && (
        <p
          role="status"
          className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          {coverage.lastDay
            ? tx(
                "The calendar ends on {date}. Add the next official holidays so working-day targets stay right.",
                { date: formatDate(`${coverage.lastDay}T12:00:00`) },
              )
            : tx(
                "No holidays are listed. Add the official holidays so working-day targets stay right.",
              )}
        </p>
      )}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label className="grid gap-1 text-sm">
          <span className="font-medium text-foreground">{tx("Date")}</span>
          <input
            type="date"
            className={`${settingsInput} w-44`}
            value={day}
            min="2020-01-01"
            max="2100-12-31"
            onChange={(e) => setDay(e.target.value)}
            required
          />
        </label>
        <label className="grid min-w-48 flex-1 gap-1 text-sm">
          <span className="font-medium text-foreground">{tx("Name")}</span>
          <input
            type="text"
            className={settingsInput}
            value={name}
            maxLength={80}
            placeholder={tx("For example, Eid al-Fitr")}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <Button type="submit" disabled={!valid || busy}>
          {tx("Add holiday")}
        </Button>
      </form>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!holidays.length}>
          <Download className="size-4" aria-hidden="true" />
          {tx("Download CSV")}
        </Button>
        <Button
          asChild
          variant="outline"
          size="sm"
          className="cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
        >
          <label>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label={tx("Import holidays from a CSV file")}
              onChange={(e) => {
                void pickCsv(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Upload className="size-4" aria-hidden="true" />
            {tx("Import CSV")}
          </label>
        </Button>
        <span className="text-xs text-muted-foreground">
          {tx("Columns: date (YYYY-MM-DD), name")}
        </span>
      </div>
      <div className="mt-4 grid gap-3">
        <h3 className="text-sm font-semibold text-foreground">
          {tx("Upcoming ({n})", { n: upcoming.length })}
        </h3>
        {upcoming.length ? (
          list(upcoming)
        ) : (
          <p className="text-sm text-muted-foreground">
            {tx("No upcoming holidays. Add the next official holidays so targets stay accurate.")}
          </p>
        )}
        {past.length > 0 && (
          <div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowPast((v) => !v)}
              aria-expanded={showPast}
            >
              {showPast
                ? tx("Hide past holidays")
                : tx("Show past holidays ({n})", { n: past.length })}
            </Button>
            {showPast && <div className="mt-2">{list(past)}</div>}
          </div>
        )}
      </div>
      <ConfirmDialog
        open={csv !== null}
        onOpenChange={(open) => !open && !importing && setCsv(null)}
        title={tx("Import holidays?")}
        description={
          csv
            ? csv.rows.length
              ? tx(
                  "{n} holidays from {file} will be added; a date already listed takes the new name.",
                  { n: csv.rows.length, file: csv.file },
                ) +
                (csv.invalid.length
                  ? " " +
                    tx("Skipped lines that aren't a date and name: {lines}.", {
                      lines: csv.invalid.slice(0, 10).join(", "),
                    })
                  : "")
              : tx("No date,name rows were found in {file}.", { file: csv.file })
            : ""
        }
        confirmLabel={csv?.rows.length ? tx("Import holidays") : tx("Close")}
        cancelLabel={tx("Cancel")}
        destructive={false}
        onConfirm={csv?.rows.length ? runImport : () => setCsv(null)}
      />
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={tx("Remove this holiday?")}
        description={
          pending
            ? tx("{name} on {date} will count as a working day again.", {
                name: pending.name,
                date: formatDate(`${pending.day}T12:00:00`),
              })
            : ""
        }
        confirmLabel={tx("Remove holiday")}
        cancelLabel={tx("Cancel")}
        onConfirm={confirmRemove}
      />
    </SettingsCard>
  );
}
