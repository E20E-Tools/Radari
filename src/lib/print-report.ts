const PRINT_STYLE =
  "<style>body{font:12px system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}</style>";

/**
 * Opens an HTML report from `serializeReport(..., "html")` in a new window and starts printing.
 * The content is already escaped by report-serialization. Returns false when the browser blocked
 * the pop-up, so the caller can tell the user.
 */
export function printReportHtml(content: string): boolean {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write(content.replace("<body>", `${PRINT_STYLE}<body>`));
  w.document.close();
  w.focus();
  w.print();
  return true;
}
