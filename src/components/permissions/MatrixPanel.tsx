import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Grid3x3 } from "lucide-react";
import { useRadarStore } from "@/lib/radar-store";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { SettingsCard, SettingsToolbar } from "@/components/manage/settings-ui";
import {
  ACCESS_LEVELS,
  SERVICE_LEVELS,
  accessFromRow,
  expiryFromInput,
  permErrorMessage,
  type AccessLevel,
  type ServiceLevel,
} from "@/lib/perm-matrix";
import { permRead, permRpc } from "./perm-api";
import { usePermGroupList, useStaffList } from "./perm-hooks";

type Subject = { type: "group" | "user"; id: string };
type QRow = {
  quadrant_id: string;
  can_view: boolean;
  can_edit: boolean;
  expires_at?: string | null;
};
type TRow = { item_id: string; can_view: boolean; can_edit: boolean; expires_at: string | null };
type SRow = { service_key: string; level: ServiceLevel; expires_at: string | null };
type Svc = { key: string; label_en: string; section: string; sort: number };

const selectCls = "h-9 rounded-md border border-input bg-background px-2 text-sm text-foreground";
const eq = (col: string, v: string) => (q: never) =>
  (q as { eq: (c: string, v: string) => unknown }).eq(col, v);

export function MatrixPanel() {
  const { tx } = useI18n();
  const groups = usePermGroupList();
  const staff = useStaffList();
  const [subject, setSubject] = useState<Subject | null>(null);
  const value = subject ? `${subject.type}:${subject.id}` : "";

  return (
    <SettingsCard
      title={tx("Permission matrix")}
      icon={Grid3x3}
      layout="stack"
      description={tx(
        "Choose a group or a person, then set access per quadrant, technology and service. “From role” keeps the access their role gives today. Admins always have full access. Every change is saved at once and recorded.",
      )}
    >
      <SettingsToolbar label={tx("Choose who to edit")}>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{tx("Edit access for")}</span>
          <select
            aria-label={tx("Group or person")}
            className={selectCls}
            value={value}
            onChange={(e) => {
              const [type, id] = e.target.value.split(":");
              setSubject(id ? { type: type as Subject["type"], id } : null);
            }}
          >
            <option value="">{tx("Choose…")}</option>
            <optgroup label={tx("Groups")}>
              {(groups.data ?? []).map((g) => (
                <option key={g.id} value={`group:${g.id}`}>
                  {g.name}
                </option>
              ))}
            </optgroup>
            <optgroup label={tx("People")}>
              {(staff.data?.users ?? [])
                .filter((u) => u.role !== "admin")
                .map((u) => (
                  <option key={u.userId} value={`user:${u.userId}`}>
                    {u.email} ({u.role})
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
      </SettingsToolbar>
      {subject ? (
        <SubjectGrid key={value} subject={subject} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {tx("Pick a group or a person to see and change their access.")}
        </p>
      )}
    </SettingsCard>
  );
}

function SubjectGrid({ subject }: { subject: Subject }) {
  const { tl, tx } = useI18n();
  const qc = useQueryClient();
  const { categories, items } = useRadarStore();
  const isUser = subject.type === "user";
  const key = ["perm", "grid", subject.type, subject.id];
  const data = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [quadrants, techs, services, catalog] = await Promise.all([
        isUser
          ? permRead<QRow>(
              "perm_user_quadrants",
              "quadrant_id,can_view,can_edit,expires_at",
              eq("user_id", subject.id),
            )
          : permRead<QRow>(
              "perm_group_quadrants",
              "quadrant_id,can_view,can_edit",
              eq("group_id", subject.id),
            ),
        permRead<TRow>(
          isUser ? "perm_user_technologies" : "perm_group_technologies",
          "item_id,can_view,can_edit,expires_at",
          eq(isUser ? "user_id" : "group_id", subject.id),
        ),
        permRead<SRow>(
          "perm_service_grants",
          "service_key,level,expires_at,subject_type,subject_id",
          (q: never) =>
            (q as { eq: (c: string, v: string) => { eq: (c: string, v: string) => unknown } })
              .eq("subject_type", subject.type)
              .eq("subject_id", subject.id),
        ),
        permRead<Svc>("perm_services", "key,label_en,section,sort"),
      ]);
      // People only: the level they have now (role + groups + their own exceptions), resolved by the database.
      const effective: Record<string, string> = {};
      if (isUser)
        await Promise.all(
          catalog.map(async (c) => {
            const { data: lvl } = await permRpc("perm_service_level", {
              _uid: subject.id,
              _svc: c.key,
            });
            if (typeof lvl === "string") effective[c.key] = lvl;
          }),
        );
      return {
        quadrants,
        techs,
        services,
        effective,
        catalog: catalog.sort((a, b) => a.sort - b.sort),
      };
    },
  });
  const [expiry, setExpiry] = useState("");
  const [techPick, setTechPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [svcDraft, setSvcDraft] = useState<Record<string, string>>({});

  const exp = expiryFromInput(expiry);
  type GrantTarget =
    | ["perm_set_quadrant_grant", { _quadrant: string }]
    | ["perm_set_technology_grant", { _item: string }];
  const call = async <T extends GrantTarget>(fn: T[0], target: T[1], level: string) => {
    if (exp === "invalid") return void toast.error(tx("The expiry date must be in the future."));
    setBusy(true);
    const args = {
      _subject_type: subject.type,
      _subject: subject.id,
      _level: level,
      _expires: level === "inherit" ? null : exp,
    };
    const { error } =
      fn === "perm_set_quadrant_grant"
        ? await permRpc("perm_set_quadrant_grant", {
            ...args,
            ...(target as { _quadrant: string }),
          })
        : await permRpc("perm_set_technology_grant", { ...args, ...(target as { _item: string }) });
    setBusy(false);
    if (error) return void toast.error(permErrorMessage(error.message));
    toast.success(tx("Access saved"));
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["perm", "audit"] });
  };

  // Service changes are collected and saved together; each row is still written and audited by the database.
  const saveServices = async () => {
    if (exp === "invalid") return void toast.error(tx("The expiry date must be in the future."));
    const changes = Object.entries(svcDraft);
    if (!changes.length) return;
    setBusy(true);
    let failed = 0;
    let firstError = "";
    for (const [svc, level] of changes) {
      const { error } = await permRpc("perm_set_service_grant", {
        _subject_type: subject.type,
        _subject: subject.id,
        _service: svc,
        _level: level,
        _expires: level === "inherit" ? null : exp,
      });
      if (error) {
        failed++;
        firstError ||= permErrorMessage(error.message);
      }
    }
    setBusy(false);
    setSvcDraft({});
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ["perm", "audit"] });
    if (failed)
      toast.error(
        tx("{failed} of {length} changes failed: {firstError}", {
          failed,
          length: changes.length,
          firstError,
        }),
      );
    else
      toast.success(
        changes.length === 1
          ? tx("{length} service change saved", { length: changes.length })
          : tx("{length} service changes saved", { length: changes.length }),
      );
  };

  const itemName = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i.name])), [items]);
  if (data.isLoading)
    return <p className="text-sm text-muted-foreground">{tx("Loading access…")}</p>;
  if (data.error || !data.data)
    return <p className="text-sm text-destructive">{tx("Could not load access.")}</p>;
  const { quadrants, techs, services, catalog, effective } = data.data;
  const pending = Object.keys(svcDraft).length;
  const expLabel = (v: string | null | undefined) =>
    v ? tx("until {v}", { v: v.slice(0, 10) }) : "";

  return (
    <div className="space-y-6">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">{tx("Expiry for new changes (optional)")}</span>
        <Input
          type="date"
          value={expiry}
          onChange={(e) => setExpiry(e.target.value)}
          className="w-44"
          aria-label={tx("Expiry date")}
        />
        {exp === "invalid" && (
          <span className="text-destructive">{tx("Choose a future date.")}</span>
        )}
        {!isUser && (
          <span className="text-xs text-muted-foreground">
            {tx("Quadrant grants for groups do not expire.")}
          </span>
        )}
      </label>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-sm">
          <caption className="mb-2 text-start font-medium text-foreground">
            {tx("Quadrants")}
          </caption>
          <thead>
            <tr className="border-b border-border text-start text-muted-foreground">
              <th className="py-2 text-start font-medium">{tx("Quadrant")}</th>
              <th className="py-2 text-start font-medium">{tx("Access")}</th>
            </tr>
          </thead>
          <tbody>
            {categories.map((c) => {
              const row = quadrants.find((r) => r.quadrant_id === c.id);
              return (
                <tr key={c.id} className="border-b border-border">
                  <td className="py-2">{c.name}</td>
                  <td className="py-2">
                    <select
                      aria-label={tx("Access to {name}", { name: c.name })}
                      className={selectCls}
                      disabled={busy}
                      value={accessFromRow(row)}
                      onChange={(e) =>
                        call(
                          "perm_set_quadrant_grant",
                          { _quadrant: c.id },
                          e.target.value as AccessLevel,
                        )
                      }
                    >
                      {ACCESS_LEVELS.map((l) => (
                        <option key={l.value} value={l.value}>
                          {tl(l.label)}
                        </option>
                      ))}
                    </select>
                    <span className="ms-2 text-xs text-muted-foreground">
                      {tl(expLabel(row?.expires_at))}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium text-foreground">{tx("Technology exceptions")}</p>
        <p className="text-xs text-muted-foreground">
          {tx("A technology grant overrides the quadrant setting for that one technology.")}
        </p>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label={tx("Technology to add")}
            className={selectCls}
            value={techPick}
            onChange={(e) => setTechPick(e.target.value)}
          >
            <option value="">{tx("Choose a technology…")}</option>
            {items
              .filter((i) => !techs.some((t) => t.item_id === i.id))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
          </select>
          <Button
            size="sm"
            type="button"
            disabled={!techPick || busy}
            onClick={() => {
              void call("perm_set_technology_grant", { _item: techPick }, "edit");
              setTechPick("");
            }}
          >
            {tx("Add with edit access")}
          </Button>
        </div>
        {techs.length > 0 && (
          <ul className="divide-y divide-border rounded-md border border-border">
            {techs.map((t) => (
              <li
                key={t.item_id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <span>
                  {itemName[t.item_id] ?? t.item_id}{" "}
                  <span className="text-xs text-muted-foreground">
                    {tl(expLabel(t.expires_at))}
                  </span>
                </span>
                <select
                  aria-label={tx("Access to {v}", { v: itemName[t.item_id] ?? t.item_id })}
                  className={selectCls}
                  disabled={busy}
                  value={accessFromRow(t)}
                  onChange={(e) =>
                    call("perm_set_technology_grant", { _item: t.item_id }, e.target.value)
                  }
                >
                  {ACCESS_LEVELS.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.value === "inherit" ? tx("Remove exception") : tl(l.label)}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-sm">
          <caption className="mb-2 text-start font-medium text-foreground">
            {tx("Services")}
          </caption>
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="py-2 text-start font-medium">{tx("Service")}</th>
              <th className="py-2 text-start font-medium">{tx("Area")}</th>
              <th className="py-2 text-start font-medium">{tx("Access")}</th>
              {isUser && <th className="py-2 text-start font-medium">{tx("Has now")}</th>}
            </tr>
          </thead>
          <tbody>
            {catalog.map((s) => {
              const row = services.find((r) => r.service_key === s.key);
              return (
                <tr key={s.key} className="border-b border-border">
                  <td className="py-2">{s.label_en}</td>
                  <td className="py-2 capitalize text-muted-foreground">{s.section}</td>
                  <td className="py-2">
                    <select
                      aria-label={tx("Access to {label_en}", { label_en: s.label_en })}
                      className={selectCls}
                      disabled={busy}
                      value={svcDraft[s.key] ?? row?.level ?? "inherit"}
                      onChange={(e) => {
                        const v = e.target.value;
                        setSvcDraft((d) => {
                          const n = { ...d };
                          if (v === (row?.level ?? "inherit")) delete n[s.key];
                          else n[s.key] = v;
                          return n;
                        });
                      }}
                    >
                      {SERVICE_LEVELS.map((l) => (
                        <option key={l.value} value={l.value}>
                          {tl(l.label)}
                        </option>
                      ))}
                    </select>
                    <span className="ms-2 text-xs text-muted-foreground">
                      {tl(expLabel(row?.expires_at))}
                    </span>
                  </td>
                  {isUser && (
                    <td className="py-2">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                        {!effective[s.key] || effective[s.key] === "none"
                          ? tx("No access")
                          : effective[s.key]}
                      </span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        <div
          className="sticky bottom-0 mt-2 flex flex-wrap items-center gap-2 border-t border-border bg-card py-2"
          role="status"
          aria-live="polite"
        >
          <span className="text-sm text-muted-foreground">
            {pending
              ? pending === 1
                ? tx("{pending} unsaved service change", { pending })
                : tx("{pending} unsaved service changes", { pending })
              : tx("No unsaved service changes")}
          </span>
          <Button type="button" size="sm" disabled={!pending || busy} onClick={saveServices}>
            {tx("Save service changes")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!pending || busy}
            onClick={() => setSvcDraft({})}
          >
            {tx("Discard")}
          </Button>
        </div>
      </div>
    </div>
  );
}
