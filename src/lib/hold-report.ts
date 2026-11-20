// R22 Hold compliance report rows and filters (pure; used by the report builder).
export type HoldReportRow = {
  kind: "hold_usage" | "assess_no_review";
  item_id: string;
  item_name: string | null;
  ring: string;
  quadrant: string | null;
  team_name: string | null;
  status: "evaluating" | "using" | "retiring" | null;
  since: string | null;
};

export type HoldReportFilter = {
  kinds?: HoldReportRow["kind"][];
  quadrants?: string[];
  teams?: string[];
  statuses?: NonNullable<HoldReportRow["status"]>[];
  query?: string;
};

export function filterHoldReport(rows: HoldReportRow[], f: HoldReportFilter): HoldReportRow[] {
  const q = f.query?.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.kinds?.length && !f.kinds.includes(r.kind)) return false;
    if (f.quadrants?.length && !f.quadrants.includes(r.quadrant ?? "")) return false;
    if (f.teams?.length && (r.kind !== "hold_usage" || !f.teams.includes(r.team_name ?? "")))
      return false;
    if (f.statuses?.length && (!r.status || !f.statuses.includes(r.status))) return false;
    if (q && !`${r.item_name ?? ""} ${r.item_id} ${r.team_name ?? ""}`.toLowerCase().includes(q))
      return false;
    return true;
  });
}

export function holdReportSummary(rows: HoldReportRow[]) {
  const hold = rows.filter((r) => r.kind === "hold_usage");
  return {
    holdItems: new Set(hold.map((r) => r.item_id)).size,
    teamsOnHold: new Set(hold.map((r) => r.team_name)).size,
    assessWithoutReview: rows.filter((r) => r.kind === "assess_no_review").length,
  };
}
