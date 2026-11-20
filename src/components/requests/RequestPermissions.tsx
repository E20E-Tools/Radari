import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getRequestWorkspaceAccess,
  getRequestDepartmentGrants,
  setRequestDepartmentGrants,
} from "@/lib/request-workspace.functions";
import { listStaff } from "@/lib/staff.functions";
import { useRadarStore } from "@/lib/radar-store";
export function RequestPermissions() {
  const { tx } = useI18n();
  const accessFn = useServerFn(getRequestWorkspaceAccess);
  const list = useServerFn(listStaff);
  const grants = useServerFn(getRequestDepartmentGrants);
  const save = useServerFn(setRequestDepartmentGrants);
  const qc = useQueryClient();
  const { categories } = useRadarStore();
  const access = useQuery({ queryKey: ["request-workspace-access"], queryFn: () => accessFn() });
  const [search, setSearch] = useState("");
  const [id, setId] = useState("");
  const [quadrants, setQuadrants] = useState<string[]>([]);
  const [security, setSecurity] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const users = useQuery({
    queryKey: ["request-permission-users", search],
    queryFn: () => list({ data: { search, pageSize: 20 } }),
    enabled: access.data?.installed === true && access.data.admin && search.length >= 2,
  });
  if (!access.data?.installed || !access.data.admin) return null;
  return (
    <section className="mt-6 space-y-4 border-t border-border pt-5">
      <h2 className="text-lg font-semibold">{tx("Request department permissions")}</h2>
      <label className="block text-sm">
        {tx("Account search")}
        <Input value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      {users.isError && (
        <p role="alert" className="text-destructive">
          {tx("Could not load accounts.")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {users.data?.users.map((u) => (
          <Button
            key={u.userId}
            variant={id === u.userId ? "default" : "outline"}
            disabled={busy || u.suspended}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const g = await grants({ data: { userId: u.userId } });
                setId(u.userId);
                setQuadrants(g.quadrants);
                setSecurity(g.security);
              } catch {
                setError("Could not load request permissions.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {u.email}
          </Button>
        ))}
      </div>
      {id && (
        <>
          <div className="flex flex-wrap gap-3">
            {categories.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={quadrants.includes(c.id)}
                  onChange={(e) =>
                    setQuadrants(
                      e.target.checked ? [...quadrants, c.id] : quadrants.filter((q) => q !== c.id),
                    )
                  }
                />
                {c.name}
              </label>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              disabled={busy}
              checked={security}
              onChange={(e) => setSecurity(e.target.checked)}
            />
            {tx("Cybersecurity request approval")}
          </label>
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await save({ data: { userId: id, quadrants, security } });
                await qc.invalidateQueries({ queryKey: ["request-workspace-access"] });
              } catch {
                setError("Could not save request permissions.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {tx("Save request permissions")}
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
