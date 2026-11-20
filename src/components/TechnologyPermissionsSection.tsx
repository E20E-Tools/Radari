import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { RequestPermissions } from "@/components/requests/RequestPermissions";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRadarStore } from "@/lib/radar-store";
import { useTechnologyPolicy } from "@/lib/use-technology-policy";
import { listStaff } from "@/lib/staff.functions";
import {
  getTechnologyPermissionAdmin,
  setCybersecurityApprover,
  setTechnologyOwner,
} from "@/lib/technology-policy.functions";
import { SettingRow, SettingsCard, settingsInput } from "@/components/manage/settings-ui";

export function TechnologyPermissionsSection() {
  const { tx } = useI18n();
  const policy = useTechnologyPolicy();
  const { items } = useRadarStore();
  const [search, setSearch] = useState("");
  const [itemId, setItemId] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useServerFn(listStaff);
  const grants = useServerFn(getTechnologyPermissionAdmin);
  const grant = useServerFn(setCybersecurityApprover);
  const owner = useServerFn(setTechnologyOwner);
  const qc = useQueryClient();
  const found = useQuery({
    queryKey: ["technology-permission-users", search],
    queryFn: () => list({ data: { search, pageSize: 20 } }),
    enabled: policy.data?.installed === true && search.trim().length >= 2,
  });
  const delegates = useQuery({
    queryKey: ["technology-cybersecurity-grants"],
    queryFn: () => grants(),
    enabled: policy.data?.installed === true,
  });
  const mutate = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["technology-policy"] });
      await qc.invalidateQueries({ queryKey: ["technology-cybersecurity-grants"] });
      toast.success(tx("Technology permissions saved"));
    } catch {
      toast.error(tx("Could not save technology permissions."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsCard
      layout="stack"
      title={tx("Technology permissions")}
      description={tx("Owners and delegated Cybersecurity approvers.")}
    >
      <RequestPermissions />
      {policy.isPending ? (
        <p role="status">{tx("Loading…")}</p>
      ) : policy.error ? (
        <p role="alert" className="text-destructive">
          {tx("Could not load technology permissions.")}
        </p>
      ) : !policy.data?.installed ? (
        <p className="text-sm text-muted-foreground">
          {tx("Pending activation. Existing permissions remain unchanged.")}
        </p>
      ) : (
        <>
          <SettingRow
            label={tx("Technology owner")}
            hint={tx("Pick a technology to change its owner.")}
            htmlFor="tp-item"
            wide
          >
            <select
              id="tp-item"
              className={settingsInput}
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
            >
              <option value="">{tx("Choose technology")}</option>
              {items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingRow
            label={tx("Account search")}
            hint={tx("Find people to make owner or Cybersecurity approver.")}
            htmlFor="tp-search"
            wide
          >
            <Input
              id="tp-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx("Search accounts")}
            />
          </SettingRow>
          {delegates.error || found.error ? (
            <p role="alert" className="text-destructive">
              {tx("Could not load accounts or approvers.")}
            </p>
          ) : null}
          <ul className="divide-y divide-border">
            {found.data?.users.map((u) => {
              const approved = delegates.data?.some((r) => r.user_id === u.userId) ?? false;
              return (
                <li key={u.userId} className="flex flex-wrap items-center gap-2 py-3">
                  <span className="min-w-0 flex-1 break-all text-sm">{u.email}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !delegates.data || u.suspended}
                    onClick={() =>
                      void mutate(() => grant({ data: { userId: u.userId, grant: !approved } }))
                    }
                  >
                    {approved
                      ? tx("Revoke Cybersecurity Approval")
                      : tx("Grant Cybersecurity Approval")}
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy || !itemId || u.suspended}
                    onClick={() =>
                      void mutate(() => owner({ data: { itemId, ownerId: u.userId } }))
                    }
                  >
                    {tx("Assign owner")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </SettingsCard>
  );
}
