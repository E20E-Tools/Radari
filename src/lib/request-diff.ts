import type { RadarItem } from "./radar-types";
import { EDIT_FIELDS, type EditField } from "./requests";

export interface DiffRow {
  field: string;
  before: string;
  after: string;
}
type Req = {
  kind: "add" | "move" | "edit" | "remove";
  payload: {
    name?: string;
    ring?: string;
    quadrant?: string;
    description?: string;
    changes?: Partial<Record<EditField, string>>;
  };
};
const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** What publishing this request changes on the radar: field, value now, value after. */
export function requestDiff(
  r: Req,
  item: Partial<RadarItem> | undefined,
  sectionName: (id: string) => string = (id) => id,
): DiffRow[] {
  const p = r.payload ?? {};
  const toAdopt = p.ring === "adopt";
  if (r.kind === "add") {
    const rows: DiffRow[] = [
      { field: "Technology", before: "Not on the radar", after: p.name ?? "" },
      { field: "Ring", before: "", after: cap(p.ring ?? "") },
      { field: "Section", before: "", after: sectionName(p.quadrant ?? "") },
    ];
    if (p.description) rows.push({ field: "Description", before: "", after: p.description });
    if (toAdopt)
      rows.push({
        field: "Cybersecurity approval",
        before: "",
        after: "Approved (from the clearance)",
      });
    return rows;
  }
  if (r.kind === "remove")
    return [
      { field: "Technology", before: `On the radar in ${cap(item?.ring ?? "")}`, after: "Removed" },
    ];
  if (r.kind === "move") {
    const rows: DiffRow[] = [
      { field: "Ring", before: cap(item?.ring ?? ""), after: cap(p.ring ?? "") },
    ];
    if (toAdopt && item?.securityStatus !== "Approved")
      rows.push({
        field: "Cybersecurity approval",
        before: item?.securityStatus || "Not set",
        after: "Approved (from the clearance)",
      });
    return rows.filter((x) => x.before !== x.after);
  }
  return Object.entries(p.changes ?? {})
    .filter(([, v]) => typeof v === "string" && v.trim())
    .map(([k, v]) => ({
      field: EDIT_FIELDS[k as EditField] ?? k,
      before: String((item as Record<string, unknown> | undefined)?.[k] ?? ""),
      after: v!,
    }))
    .filter((x) => x.before.trim() !== x.after.trim());
}
