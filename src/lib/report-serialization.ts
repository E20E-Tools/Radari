import type { ReportTable } from "./report-data";
import { neutralizeFormula } from "./item-field-rules";

export type TextReportFormat = "csv" | "json" | "html" | "md" | "txt";
export function safeSpreadsheetCell(value: string | number): string | number {
  return typeof value === "string" ? neutralizeFormula(value).text : value;
}
const csv = (value: string | number) =>
  '"' + String(safeSpreadsheetCell(value)).replace(/"/g, '""') + '"';
const html = (value: string | number) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char,
  );
const md = (value: string | number) => String(value).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
export function serializeReport(
  tables: ReportTable[],
  format: TextReportFormat,
  title: string,
): { content: string; mime: string } {
  if (format === "json")
    return {
      content: JSON.stringify({ title, generatedAt: new Date().toISOString(), tables }, null, 2),
      mime: "application/json;charset=utf-8",
    };
  if (format === "csv")
    return {
      content:
        "\uFEFF" +
        tables
          .map((table) =>
            [[table.name], table.headers, ...table.rows]
              .map((row) => row.map(csv).join(","))
              .join("\r\n"),
          )
          .join("\r\n\r\n"),
      mime: "text/csv;charset=utf-8",
    };
  if (format === "html")
    return {
      content: `<!doctype html><html lang="en"><meta charset="utf-8"><title>${html(title)}</title><body><h1>${html(title)}</h1>${tables.map((table) => `<h2>${html(table.name)}</h2><table border="1"><thead><tr>${table.headers.map((cell) => `<th>${html(cell)}</th>`).join("")}</tr></thead><tbody>${table.rows.map((row) => `<tr>${row.map((cell) => `<td>${html(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`).join("")}</body></html>`,
      mime: "text/html;charset=utf-8",
    };
  if (format === "md")
    return {
      content:
        `# ${md(title)}\n\n` +
        tables
          .map(
            (table) =>
              `## ${md(table.name)}\n\n| ${table.headers.map(md).join(" | ")} |\n| ${table.headers.map(() => "---").join(" | ")} |\n${table.rows.map((row) => `| ${row.map(md).join(" | ")} |`).join("\n")}`,
          )
          .join("\n\n"),
      mime: "text/markdown;charset=utf-8",
    };
  return {
    content:
      title +
      "\n\n" +
      tables
        .map((table) =>
          [table.name, table.headers.join("\t"), ...table.rows.map((row) => row.join("\t"))].join(
            "\n",
          ),
        )
        .join("\n\n"),
    mime: "text/plain;charset=utf-8",
  };
}
