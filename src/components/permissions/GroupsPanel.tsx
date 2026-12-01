import { useI18n } from "@/lib/i18n";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsCard, SettingRow } from "@/components/manage/settings-ui";
import { permErrorMessage } from "@/lib/perm-matrix";
import { permRead, permRpc } from "./perm-api";
import { usePermGroupList, useStaffList, type GroupRow } from "./perm-hooks";

export function GroupsPanel() {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const groups = usePermGroupList();
  const staff = useStaffList();
  const members = useQuery({
    queryKey: ["perm", "members"],
    queryFn: () =>
      permRead<{ group_id: string; user_id: string }>("perm_group_members", "group_id,user_id"),
  });
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["perm"] });

  const create = async () => {
    const { error } = await permRpc("perm_group_save", {
      _id: null,
      _name: newName,
      _description: newDesc,
    });
    if (error) return void toast.error(permErrorMessage(error.message));
    toast.success(tx("Group created"));
    setNewName("");
    setNewDesc("");
    refresh();
  };

  const sync = async () => {
    const { data, error } = await permRpc("perm_sync_quadrant_groups");
    if (error) return void toast.error(permErrorMessage(error.message));
    const n = Number(data ?? 0);
    toast.success(
      n
        ? n === 1
          ? tx("{n} quadrant group created", { n })
          : tx("{n} quadrant groups created", { n })
        : tx("Quadrant groups are up to date"),
    );
    refresh();
  };

  const byGroup = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const r of members.data ?? []) (m[r.group_id] ??= []).push(r.user_id);
    return m;
  }, [members.data]);

  return (
    <div className="space-y-6">
      <SettingsCard
        title={tx("Create a group")}
        icon={Plus}
        description={tx(
          "Groups collect people who need the same access. Grant access to the group in the Permission matrix.",
        )}
      >
        <SettingRow label={tx("Name")} htmlFor="perm-new-group" hint="1–80 characters, unique.">
          <Input
            id="perm-new-group"
            value={newName}
            maxLength={80}
            onChange={(e) => setNewName(e.target.value)}
            className="sm:w-72"
          />
        </SettingRow>
        <SettingRow label={tx("Description")} htmlFor="perm-new-desc" hint={tx("Optional.")}>
          <Input
            id="perm-new-desc"
            value={newDesc}
            maxLength={500}
            onChange={(e) => setNewDesc(e.target.value)}
            className="sm:w-72"
          />
        </SettingRow>
        <div className="flex justify-end pt-3">
          <Button type="button" onClick={create} disabled={!newName.trim()}>
            {tx("Create group")}
          </Button>
        </div>
        <SettingRow
          label={tx("Quadrant groups")}
          hint={tx(
            "Creates a group for any radar quadrant that doesn't have one yet. Existing groups are kept.",
          )}
        >
          <Button type="button" variant="outline" onClick={sync}>
            {tx("Sync quadrant groups")}
          </Button>
        </SettingRow>
      </SettingsCard>

      <SettingsCard
        title={tx("Groups")}
        icon={Users}
        layout="stack"
        description={tx(
          "One group exists for each radar quadrant and follows its name. Quadrant groups cannot be deleted.",
        )}
      >
        {groups.isLoading && (
          <p className="text-sm text-muted-foreground">{tx("Loading groups…")}</p>
        )}
        {groups.error && <p className="text-sm text-destructive">{tx("Could not load groups.")}</p>}
        <ul className="divide-y divide-border">
          {(groups.data ?? []).map((g) => (
            <GroupItem
              key={g.id}
              group={g}
              memberIds={byGroup[g.id] ?? []}
              staff={staff.data?.users ?? []}
              open={open === g.id}
              onToggle={() => setOpen(open === g.id ? null : g.id)}
              onChanged={refresh}
            />
          ))}
        </ul>
      </SettingsCard>
    </div>
  );
}

function GroupItem({
  group,
  memberIds,
  staff,
  open,
  onToggle,
  onChanged,
}: {
  group: GroupRow;
  memberIds: string[];
  staff: { userId: string; email: string; role: string }[];
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
}) {
  const { tx } = useI18n();
  const [name, setName] = useState(group.name);
  const [desc, setDesc] = useState(group.description ?? "");
  const [draft, setDraft] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState("");
  const selected = draft ?? memberIds;

  const saveDetails = async () => {
    const { error } = await permRpc("perm_group_save", {
      _id: group.id,
      _name: name,
      _description: desc,
    });
    if (error) return void toast.error(permErrorMessage(error.message));
    toast.success(tx("Group saved"));
    onChanged();
  };
  const saveMembers = async () => {
    const { error } = await permRpc("perm_group_set_members", {
      _group: group.id,
      _users: selected,
    });
    if (error) return void toast.error(permErrorMessage(error.message));
    toast.success(tx("Members saved"));
    setDraft(null);
    onChanged();
  };
  const remove = async () => {
    const { error } = await permRpc("perm_group_delete", { _id: group.id });
    if (error) return void toast.error(permErrorMessage(error.message));
    toast.success(tx("Group deleted"));
    onChanged();
  };

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-card-foreground">
            {group.name}
            {group.auto_created && (
              <span className="ms-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                {tx("Quadrant")}
              </span>
            )}
            {group.grants_cyber_approval && (
              <span className="ms-2 rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary-ink">
                {tx("Approves Adopt")}
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {memberIds.length} {memberIds.length === 1 ? "member" : "members"}
            {group.description ? ` · ${group.description}` : ""}
          </p>
        </div>
        <Button variant="outline" size="sm" type="button" aria-expanded={open} onClick={onToggle}>
          {open ? tx("Close") : tx("Manage")}
        </Button>
      </div>
      {open && (
        <div className="mt-3 space-y-4 rounded-lg border border-border p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="text-sm">
              <span className="text-muted-foreground">{tx("Name")}</span>
              <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="text-sm">
              <span className="text-muted-foreground">{tx("Description")}</span>
              <Input value={desc} maxLength={500} onChange={(e) => setDesc(e.target.value)} />
            </label>
            <Button size="sm" type="button" onClick={saveDetails} disabled={!name.trim()}>
              {tx("Save details")}
            </Button>
          </div>
          <fieldset>
            <legend className="text-sm font-medium text-foreground">{tx("Members")}</legend>
            {staff.length === 0 && (
              <p className="text-sm text-muted-foreground">{tx("Loading people…")}</p>
            )}
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {staff.map((u) => (
                <label key={u.userId} className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={selected.includes(u.userId)}
                    onChange={(e) =>
                      setDraft(
                        e.target.checked
                          ? [...selected, u.userId]
                          : selected.filter((x) => x !== u.userId),
                      )
                    }
                  />
                  <span className="truncate">{u.email}</span>
                  <span className="text-xs text-muted-foreground">({u.role})</span>
                </label>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <Button size="sm" type="button" onClick={saveMembers} disabled={!draft}>
                {tx("Save members")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                type="button"
                onClick={() => setDraft(null)}
                disabled={!draft}
              >
                {tx("Discard")}
              </Button>
            </div>
          </fieldset>
          {group.grants_cyber_approval && (
            <p className="rounded-lg bg-primary/5 p-3 text-xs text-muted-foreground">
              {tx(
                "Members of this group are Cybersecurity approvers: they clear technologies before they can enter Adopt and set Cybersecurity Approval. Admins are not approvers unless they are members. Someone who clears a technology cannot also move it to Adopt themselves.",
              )}
            </p>
          )}
          {!group.auto_created && !group.grants_cyber_approval && (
            <div className="rounded-lg border border-destructive/40 p-3">
              <p className="text-sm font-medium text-destructive">{tx("Delete group")}</p>
              <p className="text-xs text-muted-foreground">
                {tx("Members lose the access this group gives. Type the group name to confirm.")}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Input
                  aria-label={tx("Type {name} to confirm", { name: group.name })}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="sm:w-60"
                />
                <Button
                  variant="destructive"
                  size="sm"
                  type="button"
                  disabled={confirm !== group.name}
                  onClick={remove}
                >
                  <Trash2 className="size-4" aria-hidden /> {tx("Delete")}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
