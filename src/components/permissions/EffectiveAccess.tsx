import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useRadarStore } from "@/lib/radar-store";
import { permRead, permRpc } from "./perm-api";

type Row = { key: string; label: string; level: string; source: string };
type Grant = { service_key: string; subject_type: string; subject_id: string; level: string };

/** Read-only view of one person's effective access, resolved by the database for an admin caller. */
export function EffectiveAccessButton({
  userId,
  email,
  role,
  groupIds,
  groupNames,
}: {
  userId: string;
  email: string;
  role: string;
  groupIds: string[];
  groupNames: Record<string, string>;
}) {
  const { tl, tx } = useI18n();
  const [open, setOpen] = useState(false);
  const { categories } = useRadarStore();
  const [services, setServices] = useState<Row[] | null>(null);
  const [quadrants, setQuadrants] = useState<
    { id: string; name: string; view: boolean; edit: boolean; source: string }[]
  >([]);
  const [error, setError] = useState("");
  const gKey = groupIds.join(",");
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError("");
    (async () => {
      try {
        const svc = await permRead<{ key: string; label_en: string }>(
          "perm_services",
          "key,label_en",
          (q: never) => (q as { order: (c: string) => unknown }).order("sort") as never,
        );
        const grants = await permRead<Grant>(
          "perm_service_grants",
          "service_key,subject_type,subject_id,level",
        );
        const mine = grants.filter(
          (g) =>
            (g.subject_type === "user" && g.subject_id === userId) ||
            (g.subject_type === "group" && groupIds.includes(g.subject_id)),
        );
        const rows = await Promise.all(
          svc.map(async (s) => {
            const { data } = await permRpc("perm_service_level", { _uid: userId, _svc: s.key });
            const direct = mine.find((g) => g.service_key === s.key && g.subject_type === "user");
            const group = mine.find((g) => g.service_key === s.key && g.subject_type === "group");
            const source = direct
              ? "Direct"
              : group
                ? `Group: ${groupNames[group.subject_id] ?? "group"}`
                : `Role: ${role}`;
            return { key: s.key, label: s.label_en, level: String(data ?? "none"), source };
          }),
        );
        type QRow = { quadrant_id: string; user_id?: string; group_id?: string };
        const [uq, gq] = await Promise.all([
          permRead<QRow>("perm_user_quadrants", "quadrant_id,user_id"),
          permRead<QRow>("perm_group_quadrants", "quadrant_id,group_id"),
        ]);
        const qs = await Promise.all(
          categories.map(async (c) => {
            const [v, e] = await Promise.all([
              permRpc("perm_can_quadrant", { _uid: userId, _q: c.id, _edit: false }),
              permRpc("perm_can_quadrant", { _uid: userId, _q: c.id, _edit: true }),
            ]);
            const direct = uq.some((r) => r.user_id === userId && r.quadrant_id === c.id);
            const group = gq.find(
              (r) => r.quadrant_id === c.id && groupIds.includes(r.group_id ?? ""),
            );
            const source = direct
              ? "Direct"
              : group
                ? `Group: ${groupNames[group.group_id ?? ""] ?? "group"}`
                : `Role: ${role}`;
            return { id: c.id, name: c.name, view: v.data === true, edit: e.data === true, source };
          }),
        );
        if (live) {
          setServices(rows);
          setQuadrants(qs);
        }
      } catch {
        if (live) setError("Effective access could not be loaded. Try again.");
      }
    })();
    return () => {
      live = false;
    };
    // groupIds/groupNames are read fresh when opened; gKey tracks membership changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, userId, role, gKey, categories]);
  return (
    <>
      <Button variant="outline" size="sm" type="button" onClick={() => setOpen(true)}>
        <KeyRound className="size-4" aria-hidden /> {tx("Access")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{tx("Effective access")}</SheetTitle>
            <SheetDescription>
              {tx(
                "{email} — what this person can do now, and where it comes from. Change it in the Permission matrix tab.",
                { email },
              )}
            </SheetDescription>
          </SheetHeader>
          {error && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {error}
            </p>
          )}
          {!services && !error && (
            <p className="mt-4 text-sm text-muted-foreground">{tx("Loading…")}</p>
          )}
          {services && (
            <div className="mt-4 space-y-5 px-4 pb-6">
              <section>
                <h3 className="mb-2 text-sm font-semibold text-foreground">{tx("Quadrants")}</h3>
                <ul className="divide-y divide-border rounded-md border border-border text-sm">
                  {quadrants.map((q) => (
                    <li key={q.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="min-w-0 flex-1">{q.name}</span>
                      <span className="text-muted-foreground">
                        {q.edit ? tx("Edit") : q.view ? tx("View") : tx("No access")}
                      </span>
                      <span className="w-36 truncate text-end text-xs text-muted-foreground">
                        {q.source}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              <section>
                <h3 className="mb-2 text-sm font-semibold text-foreground">{tx("Services")}</h3>
                <ul className="divide-y divide-border rounded-md border border-border text-sm">
                  {services.map((s) => (
                    <li key={s.key} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <span className="min-w-0 flex-1">{tl(s.label)}</span>
                      <span
                        className={
                          s.level === "none"
                            ? "text-muted-foreground"
                            : "font-medium text-foreground"
                        }
                      >
                        {s.level === "none" ? tx("No access") : s.level}
                      </span>
                      <span className="w-36 truncate text-end text-xs text-muted-foreground">
                        {s.source}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
