import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listStaff } from "@/lib/staff.functions";
import { listCommitteeManagers, setCommitteeManager } from "@/lib/committee-members.functions";
import { SettingRow, SettingsCard, SettingsSubheading } from "@/components/manage/settings-ui";

/** Admin-only grant UI for the committee manager capability. Enforced in the database; changes are audited. */
export function CommitteeManagersSection() {
  const { tx } = useI18n();
  const list = useServerFn(listCommitteeManagers);
  const users = useServerFn(listStaff);
  const set = useServerFn(setCommitteeManager);
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const managers = useQuery({ queryKey: ["committee-managers"], queryFn: () => list() });
  const found = useQuery({
    queryKey: ["committee-managers", "search", search],
    queryFn: () => users({ data: { search, pageSize: 10 } }),
    enabled: search.trim().length >= 2,
  });
  const change = async (userId: string, grant: boolean) => {
    try {
      await set({ data: { userId, grant } });
      toast.success(grant ? tx("Committee manager added") : tx("Committee manager removed"));
      await qc.invalidateQueries({ queryKey: ["committee-managers"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Unable to update"));
    }
  };
  const current = new Set((managers.data ?? []).map((m) => m.userId));
  return (
    <SettingsCard
      layout="stack"
      title={<>{tx("Committee managers")}</>}
      description={
        <>
          {tx(
            "Committee managers can open the governance committee page only. Administrators always have this access.",
          )}
        </>
      }
    >
      {managers.error && (
        <p className="text-sm text-destructive">{tx("Unable to load committee managers.")}</p>
      )}
      <SettingsSubheading>{tx("Current committee managers")}</SettingsSubheading>
      <ul className="divide-y divide-border rounded-lg border border-border px-3">
        {(managers.data ?? []).map((m) => (
          <li key={m.userId} className="flex items-center gap-3 py-2 text-sm">
            <span className="flex-1">{m.email}</span>
            <Button size="sm" variant="ghost" onClick={() => change(m.userId, false)}>
              {tx("Remove")}
            </Button>
          </li>
        ))}
        {managers.data?.length === 0 && (
          <li className="py-2 text-sm text-muted-foreground">{tx("No committee managers yet.")}</li>
        )}
      </ul>
      <SettingRow
        label={tx("Add from existing accounts")}
        hint={tx("Search by email, then press Add.")}
        wide
      >
        <Input
          aria-label={tx("Search accounts by email")}
          value={search}
          maxLength={255}
          placeholder={tx("Search by email")}
          onChange={(e) => setSearch(e.target.value)}
        />
      </SettingRow>
      <ul className="space-y-1">
        {(found.data?.users ?? [])
          .filter((u) => !current.has(u.userId))
          .map((u) => (
            <li key={u.userId} className="flex items-center gap-3 text-sm">
              <span className="flex-1">
                {u.email} <span className="text-muted-foreground">({u.role})</span>
              </span>
              <Button size="sm" variant="outline" onClick={() => change(u.userId, true)}>
                {tx("Add")}
              </Button>
            </li>
          ))}
      </ul>
    </SettingsCard>
  );
}
