/**
 * Per-person pins for shared AI dashboard panels (review 2026-11-27 L5).
 *
 * Private panels keep their pin on the panel row (`ai_dashboard_panels.pinned`). A shared panel's
 * row pin is only the default; each person's own choice lives in `ai_dashboard_panel_pins`, so an
 * admin unpinning a shared panel no longer hides it for everyone, and everyone can pin or unpin it
 * for themself (migration 0160). If that table is ever missing the old behaviour stays:
 * missing table means pending, never an error.
 */
export interface PanelPinRow {
  id: string;
  owner_id: string;
  pinned: boolean;
  shared: boolean;
}
export type PinTable = { installed: boolean; pins: Map<string, boolean> };

/** PostgREST / Postgres codes for "this table does not exist (yet)". */
export function isMissingTable(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "42P01" || code === "PGRST205";
}

export function readPinRows(data: unknown, error: unknown): PinTable {
  if (error) return { installed: !isMissingTable(error), pins: new Map() };
  const pins = new Map<string, boolean>();
  for (const r of Array.isArray(data) ? data : []) {
    const row = r as { panel_id?: unknown; pinned?: unknown };
    if (typeof row?.panel_id === "string" && typeof row.pinned === "boolean")
      pins.set(row.panel_id, row.pinned);
  }
  return { installed: true, pins };
}

/** Whether the person sees this panel as pinned. */
export function effectivePinned(row: PanelPinRow, table: PinTable): boolean {
  if (row.shared && table.installed) return table.pins.get(row.id) ?? row.pinned;
  return row.pinned;
}

/** Whether the person may pin or unpin it (owner: own private panels; anyone: shared ones). */
export function canPin(row: PanelPinRow, userId: string, table: PinTable): boolean {
  if (row.shared) return table.installed || row.owner_id === userId;
  return row.owner_id === userId;
}

/** Where a pin change is written: the person's own pin row, the panel row, or nowhere. */
export function pinTarget(
  row: PanelPinRow,
  userId: string,
  installed: boolean,
): "personal" | "panel" | "denied" {
  if (row.shared && installed) return "personal";
  return row.owner_id === userId ? "panel" : "denied";
}
