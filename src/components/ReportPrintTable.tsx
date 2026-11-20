import type { ReportTable } from "@/lib/report-data";

/** Wide report tables print as labelled records, without changing export data. */
export function ReportPrintTable({ table }: { table: ReportTable }) {
  const identityIndex = table.headers.findIndex((header) =>
    ["Name", "Technology", "Target"].includes(header),
  );
  return (
    <div className="report-print-records hidden">
      {table.rows.map((row, index) => (
        <table className="report-print-record" key={index}>
          <colgroup>
            <col className="report-print-label-column" />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th colSpan={2}>
                {table.name} · {index + 1} / {table.rows.length}
                {identityIndex >= 0 && row[identityIndex] ? ` — ${row[identityIndex]}` : ""}
              </th>
            </tr>
          </thead>
          <tbody>
            {table.headers.map((header, col) => (
              <tr key={header}>
                <th scope="row">{header}</th>
                <td>{String(row[col] ?? "") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}
