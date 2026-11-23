import { useI18n } from "@/lib/i18n";
import type { Ref } from "react";
import { RadarChart } from "@/components/RadarChart";
import { ReportPrintTable } from "@/components/ReportPrintTable";
import type { PlottedBlip } from "@/lib/radar-geometry";
import type { ReportPart, ReportTable } from "@/lib/report-data";
import { formatDate } from "@/lib/format-date";

/** Report preview; stays mounted (hidden) so print and Word export can capture it. */
export function ReportPreview({
  root,
  preview,
  settings,
  chosen,
  parts,
  blips,
  tables,
}: {
  root: Ref<HTMLDivElement>;
  preview: boolean;
  settings: { title: string };
  chosen: unknown[];
  parts: ReportPart[];
  blips: PlottedBlip[];
  tables: ReportTable[];
}) {
  const { tl, tx } = useI18n();
  return (
    <div
      id="report-preview"
      ref={root}
      className={`pdf-report space-y-6 bg-background text-foreground ${preview ? "mt-6" : "hidden print:block"}`}
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-border pb-4">
        <h3 className="text-lg font-semibold">
          {tx("{title} — report", { title: tl(settings.title) })}
        </h3>
        <span className="text-sm text-muted-foreground">
          {tx("{v} · {length} technologies", {
            v: formatDate(new Date()),
            length: chosen.length,
          })}
        </span>
      </header>
      {parts.includes("radar") && (
        <div data-report-visual="Current radar" className="mx-auto max-w-3xl bg-background">
          <RadarChart blips={blips} onSelect={() => {}} />
        </div>
      )}
      {tables.map((table) => (
        <section key={table.name} className="report-section">
          <h3 className="mb-3 text-base font-semibold">
            {table.name} · {table.rows.length}
          </h3>
          {!table.rows.length ? (
            <p className="text-sm text-muted-foreground">{tx("No data in this selection.")}</p>
          ) : (
            <>
              {table.headers.length > 6 && <ReportPrintTable table={table} />}
              <div
                className={
                  table.headers.length > 6 ? "overflow-x-auto print:hidden" : "overflow-x-auto"
                }
              >
                <table className="report-table w-full text-xs">
                  <thead>
                    <tr>
                      {table.headers.map((h) => (
                        <th className="border-b border-border p-2 text-start" key={h}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, index) => (
                      <tr className="border-b border-border" key={index}>
                        {row.map((cell, n) => (
                          <td className="max-w-64 p-2 align-top break-words" key={n}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ))}
    </div>
  );
}
