/**
 * Phone table cards (`.table-stack`, see styles.css): each body cell shows its column name from
 * the header row, so tables need no per-cell markup. A `data-label` written in the markup wins;
 * labels filled in here carry `data-label-auto` so they can follow header changes.
 */

/** Header text a sighted reader sees: text inside `.sr-only` (icon-only or action columns) is skipped. */
export function visibleText(el: Element): string {
  let out = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) out += node.textContent ?? "";
    else if (node.nodeType === 1 && !(node as Element).classList.contains("sr-only"))
      out += visibleText(node as Element);
  }
  return out.replace(/\s+/g, " ").trim();
}

/** One label per column of the last header row (a header spanning columns repeats). */
export function headerLabels(table: HTMLTableElement): string[] {
  const rows = table.tHead?.rows;
  const row = rows?.[rows.length - 1];
  const out: string[] = [];
  if (!row) return out;
  for (const cell of Array.from(row.cells)) {
    const text = visibleText(cell);
    for (let i = 0; i < Math.max(1, cell.colSpan); i++) out.push(text);
  }
  return out;
}

/**
 * Explicit table roles. The card layout sets `display: block` on the table and its parts, and some
 * browsers (Safari with VoiceOver in particular) then stop exposing it as a table, so a screen
 * reader would no longer name the column for each value. The roles match the elements' own.
 */
export function restoreTableRoles(table: HTMLTableElement): void {
  const set = (el: Element, role: string) => {
    if (el.getAttribute("role") !== role) el.setAttribute("role", role);
  };
  set(table, "table");
  const groups = [table.tHead, ...Array.from(table.tBodies), table.tFoot];
  for (const group of groups) {
    if (!group) continue;
    set(group, "rowgroup");
    for (const row of Array.from(group.rows)) {
      set(row, "row");
      for (const cell of Array.from(row.cells)) {
        if (cell.tagName !== "TH") set(cell, "cell");
        else set(cell, group === table.tHead ? "columnheader" : "rowheader");
      }
    }
  }
}

/**
 * Labels every single-column body cell. The first column with a visible header is the card's
 * title and gets no label; neither do cells spanning columns (empty-state rows) or columns whose
 * header is only for screen readers.
 */
export function labelStackTable(table: HTMLTableElement): void {
  const labels = headerLabels(table);
  const title = labels.findIndex(Boolean);
  if (title < 0) return;
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      let col = 0;
      for (const cell of Array.from(row.cells)) {
        const span = Math.max(1, cell.colSpan);
        const auto = cell.hasAttribute("data-label-auto");
        if (auto || !cell.hasAttribute("data-label")) {
          const label = span === 1 && col !== title ? (labels[col] ?? "") : "";
          if (label) {
            if (cell.getAttribute("data-label") !== label) cell.setAttribute("data-label", label);
            if (!auto) cell.setAttribute("data-label-auto", "");
          } else if (auto) {
            cell.removeAttribute("data-label");
            cell.removeAttribute("data-label-auto");
          }
        }
        col += span;
      }
    }
  }
}

export function labelStackTables(root: ParentNode = document): void {
  root.querySelectorAll<HTMLTableElement>("table.table-stack").forEach((table) => {
    restoreTableRoles(table);
    labelStackTable(table);
  });
}

/** Same breakpoint as the `.table-stack` card layout in styles.css. */
export const STACK_MEDIA = "(max-width: 39.999rem)";
