import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getRequestWorkspaceAccess } from "@/lib/request-workspace.functions";
import { Check, Minus, Pencil, Plus, Save, ShieldCheck, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { useTechnologyPolicy } from "@/lib/use-technology-policy";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Access = true | false | [string, string];
/** Describes existing permissions only; all enforcement remains in server/database checks. */
type Row = { label: [string, string]; access: Access[] };
const DEFAULT_ROWS: { label: [string, string]; access: [Access, Access, Access] }[] = [
  {
    label: ["Browse live radar & technologies", "Browse live radar & technologies"],
    access: [true, true, true],
  },
  {
    label: [
      "Read internal technology details & export technology data",
      "Read internal technology details & export technology data",
    ],
    access: [true, true, true],
  },
  {
    label: [
      "Submit and follow own technology requests",
      "Submit and follow own technology requests",
    ],
    access: [true, true, true],
  },
  {
    label: ["Add, edit or delete technologies", "Add, edit or delete technologies"],
    access: [["Direct edit", "Direct edit"], ["Direct edit", "Direct edit"], false],
  },
  {
    label: ["Change rings, quadrants & placement", "Change rings, quadrants & placement"],
    access: [true, true, false],
  },
  {
    label: [
      "Import technologies — Add / Update / Merge",
      "Import technologies — Add / Update / Merge",
    ],
    access: [true, true, false],
  },
  {
    label: ["Replace radar data & restore backups", "Replace radar data & restore backups"],
    access: [true, false, false],
  },
  {
    label: ["Review and decide technology requests", "Review and decide technology requests"],
    access: [["Admin decision", "Admin decision"], false, false],
  },
  {
    label: [
      "Apply approved requests to the live radar",
      "Apply approved requests to the live radar",
    ],
    access: [true, false, false],
  },
  {
    label: [
      "Write assessments & maintain ownership / reviews",
      "Write assessments & maintain ownership / reviews",
    ],
    access: [true, ["Own assessments / stewardship", "Own assessments / stewardship"], false],
  },
  {
    label: [
      "Approve assessments & configure governance",
      "Approve assessments & configure governance",
    ],
    access: [true, false, false],
  },
  {
    label: [
      "Manage governance committee (admins and granted committee managers only)",
      "Manage governance committee (admins and granted committee managers only)",
    ],
    access: [true, false, false],
  },
  {
    label: ["Manage accounts, roles & guest entry", "Manage accounts, roles & guest entry"],
    access: [true, false, false],
  },
  {
    label: [
      "Configure appearance, company sign-in & security",
      "Configure appearance, company sign-in & security",
    ],
    access: [true, false, false],
  },
  {
    label: [
      "Manage AI providers, connections, webhooks & API keys",
      "Manage AI providers, connections, webhooks & API keys",
    ],
    access: [true, false, false],
  },
  {
    label: [
      "View administration activity & visitor statistics",
      "View administration activity & visitor statistics",
    ],
    access: [true, false, false],
  },
];

const COMMITTEE_ROW: Row = DEFAULT_ROWS.find((r) =>
  r.label[0].startsWith("Manage governance committee"),
) as Row;

function cellKind(a: Access): "yes" | "no" | "note" {
  return a === true ? "yes" : a === false ? "no" : "note";
}

export function PermissionMatrix() {
  const { tx, tl } = useI18n();
  const { settings, setSettings } = useRadarStore();
  const policy = useTechnologyPolicy();
  const requestAccessFn = useServerFn(getRequestWorkspaceAccess);
  const requestAccess = useQuery({
    queryKey: ["request-workspace-access"],
    queryFn: () => requestAccessFn(),
    retry: false,
  });
  const index = 0;
  const headings = [tl("Full"), tl("Modify"), tl("Read only")];
  const custom = settings.permissionMatrix as Row[] | undefined;
  // Saved matrices predate the committee row; show it in memory without overwriting saved settings.
  const saved: Row[] = useMemo(
    () =>
      custom
        ? custom.some((r) => r.label[0].startsWith("Manage governance committee"))
          ? custom
          : [...custom, COMMITTEE_ROW]
        : DEFAULT_ROWS,
    [custom],
  );
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Row[]>(saved);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!editing) setDraft(saved);
  }, [saved, editing]);
  const rows = (editing ? draft : saved).map((row) => {
    // Normalize only retired default wording in memory; never overwrite saved/custom settings.
    const replacements: Record<string, string> = {
      "Browse radar, technologies & published editions": "Browse live radar & technologies",
      "Review requests & vote in committee": "Review and decide technology requests",
      "Publish approved requests & radar editions": "Apply approved requests to the live radar",
    };
    const obsoleteReview = row.label[0] === "Review requests & vote in committee";
    const label: [string, string] = [replacements[row.label[0]] ?? row.label[0], row.label[1]];
    return { ...row, label, access: obsoleteReview ? [true, false, false] : row.access };
  });
  if (policy.data?.installed && !editing) {
    const conditional: Record<string, Access[]> = {
      "Add, edit or delete technologies": [
        true,
        [
          "Assigned quadrants; owners edit metadata only",
          "Assigned quadrants; owners edit metadata only",
        ],
        ["Assigned owner edits metadata only", "Assigned owner edits metadata only"],
      ],
      "Change rings, quadrants & placement": [
        true,
        ["Both assigned quadrants", "Both assigned quadrants"],
        false,
      ],
      "Import technologies — Add / Update / Merge": [
        true,
        [
          "Assigned quadrants; separate cybersecurity grant for approvals",
          "Assigned quadrants; separate cybersecurity grant for approvals",
        ],
        false,
      ],
      "Write assessments & maintain ownership / reviews": [
        true,
        [
          "Assigned quadrants or owned technology; owner assignment is admin-only",
          "Assigned quadrants or owned technology; owner assignment is admin-only",
        ],
        [
          "Owned technology; assessment record rules still apply",
          "Owned technology; assessment record rules still apply",
        ],
      ],
    };
    for (const row of rows) row.access = conditional[row.label[0]] ?? row.access;
    rows.push({
      label: ["Edit technology metadata", "Edit technology metadata"],
      access: [
        true,
        ["Assigned quadrants or owned technology", "Assigned quadrants or owned technology"],
        ["Assigned owner only", "Assigned owner only"],
      ],
    });
    rows.push({
      label: ["Cybersecurity Approval", "Cybersecurity Approval"],
      access: [
        true,
        ["Explicit Cybersecurity grant only", "Explicit Cybersecurity grant only"],
        ["Explicit Cybersecurity grant only", "Explicit Cybersecurity grant only"],
      ],
    });
    rows.push({
      label: [
        "Assign technology owners and Cybersecurity approvers",
        "Assign technology owners and Cybersecurity approvers",
      ],
      access: [true, false, false],
    });
  }
  if (requestAccess.data?.installed && !editing) {
    rows.push({
      label: ["Create new technology requests", "Create new technology requests"],
      access: [true, true, ["Assigned radar departments only", "Assigned radar departments only"]],
    });
    rows.push({
      label: [
        "Request technology changes and ring moves",
        "Request technology changes and ring moves",
      ],
      access: [
        true,
        true,
        ["Technology owner or authorized department", "Technology owner or authorized department"],
      ],
    });
    rows.push({
      label: ["Read requests and request reports", "Read requests and request reports"],
      access: [
        true,
        true,
        ["Requester or authorized department", "Requester or authorized department"],
      ],
    });
    rows.push({
      label: ["Adopt second approval after Admin", "Adopt second approval after Admin"],
      access: [
        ["Explicit Cybersecurity request grant", "Explicit Cybersecurity request grant"],
        ["Explicit Cybersecurity request grant", "Explicit Cybersecurity request grant"],
        ["Explicit Cybersecurity request grant", "Explicit Cybersecurity request grant"],
      ],
    });
    rows.push({
      label: [
        "Assign request department and security permissions",
        "Assign request department and security permissions",
      ],
      access: [true, false, false],
    });
  }
  const update = (r: number, fn: (row: Row) => Row) =>
    setDraft((d) => d.map((row, i) => (i === r ? fn(row) : row)));
  const setLabel = (r: number, v: string) =>
    update(r, (row) => {
      const label: [string, string] = [...row.label];
      label[index] = v;
      return { ...row, label };
    });
  const setKind = (r: number, c: number, kind: string) =>
    update(r, (row) => {
      const access = [...row.access];
      access[c] = kind === "yes" ? true : kind === "no" ? false : ["", ""];
      return { ...row, access };
    });
  const setNote = (r: number, c: number, v: string) =>
    update(r, (row) => {
      const access = [...row.access];
      const cur = access[c];
      const note: [string, string] = Array.isArray(cur) ? [...cur] : ["", ""];
      note[index] = v;
      access[c] = note;
      return { ...row, access };
    });
  const save = async (next: Row[] | undefined) => {
    setBusy(true);
    setMessage("");
    try {
      const ok = await setSettings({ ...settings, permissionMatrix: next });
      setMessage(ok ? "Saved" : "Not saved");
      if (ok) setEditing(false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="mt-6" aria-labelledby="permission-matrix-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="permission-matrix-title"
          className="flex items-center gap-2 font-display text-lg font-semibold text-foreground"
        >
          <ShieldCheck className="size-5 text-primary" />
          {tx("Access by responsibility")}
        </h2>
        <div className="flex items-center gap-2">
          <span role="status" className="text-sm text-muted-foreground">
            {message}
          </span>
          {editing ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setEditing(false)} disabled={busy}>
                <X /> {tx("Cancel")}
              </Button>
              <Button size="sm" onClick={() => void save(draft)} disabled={busy}>
                <Save /> {tx("Save")}
              </Button>
            </>
          ) : (
            <>
              {settings.permissionMatrix && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void save(undefined)}
                  disabled={busy}
                >
                  {tx("Reset to default")}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil /> {tx("Edit")}
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="mt-4 overflow-x-auto rounded-lg border border-border">
        <Table className="min-w-[640px]">
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead className="w-[43%] px-4 text-start">{tx("Responsibility")}</TableHead>
              {headings.map((heading, i) => (
                <TableHead key={heading} className="px-4 py-3 text-start">
                  <span className="block font-semibold text-foreground">{tl(heading)}</span>
                  <span className="text-xs">{["Admin", "Editor", "Viewer"][i]}</span>
                </TableHead>
              ))}
              {editing && <TableHead className="w-10" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, r) => (
              <TableRow key={editing ? r : row.label[0] + r}>
                <TableCell className="px-4 py-3 font-medium text-foreground">
                  {editing ? (
                    <Input
                      value={row.label[index]}
                      onChange={(e) => setLabel(r, e.target.value)}
                      aria-label={tx("Responsibility")}
                    />
                  ) : (
                    (row.label?.[0] ?? "")
                  )}
                </TableCell>
                {[0, 1, 2].map((i) => {
                  const access = row.access[i] ?? false;
                  if (editing)
                    return (
                      <TableCell key={i} className="space-y-2 px-4 py-3">
                        <select
                          className="w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                          value={cellKind(access)}
                          onChange={(e) => setKind(r, i, e.target.value)}
                          aria-label={headings[i]}
                        >
                          <option value="yes">{tx("Allowed")}</option>
                          <option value="no">{tx("Not allowed")}</option>
                          <option value="note">{tx("With note")}</option>
                        </select>
                        {Array.isArray(access) && (
                          <Input
                            className="h-8 text-xs"
                            value={access[index]}
                            onChange={(e) => setNote(r, i, e.target.value)}
                            placeholder={tx("e.g. Approval required")}
                          />
                        )}
                      </TableCell>
                    );
                  return (
                    <TableCell key={i} className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-2 ${access === false ? "text-muted-foreground" : "text-primary"}`}
                      >
                        {access === false ? (
                          <Minus className="size-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Check className="size-4 shrink-0" aria-hidden="true" />
                        )}
                        <span className="text-xs leading-5">
                          {access === true
                            ? tx("Allowed")
                            : access === false
                              ? tx("Not allowed")
                              : (access?.[0] ?? "")}
                        </span>
                      </span>
                    </TableCell>
                  );
                })}
                {editing && (
                  <TableCell className="px-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={tx("Remove row")}
                      onClick={() => setDraft((d) => d.filter((_, j) => j !== r))}
                    >
                      <Trash2 />
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {editing && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => setDraft((d) => [...d, { label: ["", ""], access: [true, false, false] }])}
        >
          <Plus /> {tx("Add row")}
        </Button>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {tx(
          "This table is for reference only; editing it does not change the real access enforced by the server. Request decisions belong to administrators.",
        )}
      </p>
      <p className="mt-3 text-xs text-muted-foreground">
        {tx(
          "Services are managed in Settings → Radar settings → Features. Disabling preserves data and blocks use; the selected audience never grants extra permissions. Saving requires a reason and is audited. Core services cannot be disabled.",
        )}
      </p>
    </section>
  );
}
