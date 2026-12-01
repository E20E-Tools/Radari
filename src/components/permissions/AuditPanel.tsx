import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingsCard, SettingsToolbar } from "@/components/manage/settings-ui";
import { safeCsvCell } from "@/lib/item-field-rules";
import { auditGroupNames } from "@/lib/perm-matrix";
import { permRead } from "./perm-api";
import { usePermGroupList, useStaffList } from "./perm-hooks";
import { formatDateTime } from "@/lib/format-date";

type AuditRow = {
  id: number;
  actor: string | null;
  action: string;
  subject_type: string | null;
  subject_id: string | null;
  target: string | null;
  details: unknown;
  created_at: string;
};

const ACTION_LABELS: Record<string, string> = {
  set_user_groups: "Changed a person's groups",
  set_group_members: "Changed group members",
  group_create: "Created a group",
  group_update: "Edited a group",
  group_delete: "Deleted a group",
  set_quadrant_grant: "Changed quadrant access",
  set_technology_grant: "Changed technology access",
  set_service_grant: "Changed service access",
  quadrant_group_sync: "Synced quadrant groups",
  migrate_editor_quadrants: "Moved editor quadrant limits into groups",
};
const label = (a: string) => ACTION_LABELS[a] ?? a.replace(/_/g, " ");

export function AuditPanel() {
  const { tx, tl } = useI18n();
  const [action, setAction] = useState("");
  const staff = useStaffList();
  const groups = usePermGroupList();
  const rows = useQuery({
    queryKey: ["perm", "audit"],
    queryFn: () =>
      permRead<AuditRow>(
        "perm_audit",
        "id,actor,action,subject_type,subject_id,target,details,created_at",
        (q: never) =>
          (q as { order: (c: string, o: object) => { limit: (n: number) => unknown } })
            .order("created_at", { ascending: false })
            .limit(500),
      ),
  });
  const names = useMemo(() => {
    const m: Record<string, string> = {};
    for (const u of staff.data?.users ?? []) m[u.userId] = u.email;
    for (const g of groups.data ?? []) m[g.id] = g.name;
    return m;
  }, [staff.data, groups.data]);
  const auditNames = useMemo(() => auditGroupNames(rows.data ?? []), [rows.data]);
  const who = (id: string | null) => (id ? (names[id] ?? "Former account") : "System");
  const subject = (r: AuditRow) =>
    !r.subject_id
      ? "—"
      : (names[r.subject_id] ??
        auditNames[r.subject_id] ??
        (r.subject_type === "group" ? "Deleted group" : "Former account"));
  const list = (rows.data ?? []).filter((r) => !action || r.action === action);
  const actions = [...new Set((rows.data ?? []).map((r) => r.action))];
  const detail = (r: AuditRow) => {
    const d = (r.details ?? {}) as { level?: unknown; expires_at?: unknown };
    return typeof d.level === "string"
      ? `→ ${tl(d.level)}${d.expires_at ? ` ${tx("until {v}", { v: String(d.expires_at).slice(0, 10) })}` : ""}`
      : "";
  };

  const exportCsv = () => {
    const head = ["When", "Who", "Action", "Applies to", "Target", "Change"];
    const body = list.map((r) => [
      r.created_at,
      who(r.actor),
      label(r.action),
      subject(r),
      r.target ?? "",
      detail(r),
    ]);
    const csv = [head, ...body].map((l) => l.map(safeCsvCell).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "permission-changes.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <SettingsCard
      title={tx("Permission changes")}
      icon={History}
      layout="stack"
      description={tx(
        "Every change to groups, members and access, newest first. This record cannot be edited.",
      )}
    >
      <SettingsToolbar label={tx("Filter permission changes")}>
        <select
          aria-label={tx("Filter by action")}
          className="h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground"
          value={action}
          onChange={(e) => setAction(e.target.value)}
        >
          <option value="">{tx("All changes")}</option>
          {actions.map((a) => (
            <option key={a} value={a}>
              {tl(label(a))}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={exportCsv}
          disabled={!list.length}
        >
          <Download className="size-4" aria-hidden /> {tx("Export CSV")}
        </Button>
      </SettingsToolbar>
      {rows.isLoading && <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>}
      {rows.error && (
        <p className="text-sm text-destructive">{tx("Could not load permission changes.")}</p>
      )}
      {!rows.isLoading && !list.length && (
        <p className="text-sm text-muted-foreground">{tx("No permission changes yet.")}</p>
      )}
      {list.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table-stack w-full text-sm sm:min-w-[40rem]">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                {["When", "Who", "Action", "Applies to", "Target", "Change"].map((h) => (
                  <th key={h} className="py-2 pe-3 text-start font-medium">
                    {tl(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-b border-border">
                  <td className="py-2 pe-3 whitespace-nowrap">{formatDateTime(r.created_at)}</td>
                  <td className="py-2 pe-3">{who(r.actor)}</td>
                  <td className="py-2 pe-3">{tl(label(r.action))}</td>
                  <td className="py-2 pe-3">{subject(r)}</td>
                  <td className="py-2 pe-3">{names[r.target ?? ""] ?? r.target ?? ""}</td>
                  <td className="py-2 pe-3 text-muted-foreground">{detail(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SettingsCard>
  );
}
