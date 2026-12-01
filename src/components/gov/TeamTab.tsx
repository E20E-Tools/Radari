import { initials } from "@/lib/govcom-parts";
import { useGovcomParts } from "./use-govcom-parts";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link2, Pencil, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getGovMetrics, type GovBoard } from "@/lib/gov.functions";
import { listStaff } from "@/lib/staff.functions";
import {
  MAJORITY_LABEL,
  ROLE_LABEL,
  quarterOf,
  quarterRange,
  type GovMember,
  type GovRole,
} from "@/lib/gov";
import { GovRulesForm } from "./GovRules";
import { useGovMutate } from "./query";
import { Card, Empty, Field, Pill, Stat } from "./ui";
import { fieldClass, fmt, todayIso } from "./ui-helpers";

/** Committee members, roles, terms and activity; managers add people, admins grant the manager role. */
export function TeamTab({ board }: { board: GovBoard }) {
  const load = useServerFn(getGovMetrics);
  const period = quarterOf();
  const metrics = useQuery({
    queryKey: ["gov-metrics", period],
    queryFn: () => load({ data: quarterRange(period) }),
  });
  const [edit, setEdit] = useState<GovMember | "new" | null>(null);
  const today = todayIso();
  const inTerm = (m: GovMember) =>
    m.active && (!m.term_start || m.term_start <= today) && (!m.term_end || m.term_end >= today);
  const voters = board.members.filter(
    (m) => inTerm(m) && (m.role === "chair" || m.role === "member"),
  );
  const s = board.settings;
  const quorum = !voters.length
    ? null
    : s?.quorum_mode === "fixed" && s.quorum_fixed > 0
      ? Math.min(s.quorum_fixed, voters.length)
      : Math.floor(voters.length / 2) + 1;
  const cards = useGovcomParts().team === "cards";
  const activity = new Map((metrics.data?.members ?? []).map((m) => [m.id, m]));
  const hasChair = voters.some((m) => m.role === "chair");
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat
          label="Voting members"
          value={voters.length}
          tone={voters.length ? "neutral" : "bad"}
        />
        <Stat
          label="Quorum now"
          value={quorum ?? "—"}
          hint={s?.quorum_mode === "fixed" ? "Fixed" : "More than half"}
        />
        <Stat
          label="Majority rule"
          value={s ? MAJORITY_LABEL[s.majority_rule].split(" (")[0] : "—"}
        />
        <Stat
          label="Chair"
          value={hasChair ? "Set" : "Missing"}
          tone={hasChair ? "good" : "warn"}
        />
      </div>
      <Card
        title="Team"
        action={
          board.access.manager && (
            <Button size="sm" onClick={() => setEdit("new")}>
              <UserPlus className="size-4" aria-hidden="true" /> Add member
            </Button>
          )
        }
      >
        {board.members.length && cards ? (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {board.members.map((m) => {
              const a = activity.get(m.id);
              return (
                <li
                  key={m.id}
                  className={`flex gap-3 rounded-xl border border-border bg-card p-3 ${m.active ? "" : "text-muted-foreground"}`}
                >
                  <span
                    aria-hidden="true"
                    className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary-ink"
                  >
                    {initials(m.name)}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold [overflow-wrap:anywhere]">{m.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {ROLE_LABEL[m.role]}
                          {m.title && ` · ${m.title}`}
                        </p>
                      </div>
                      {board.access.manager && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${m.name}`}
                          onClick={() => setEdit(m)}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                    <p className="flex flex-wrap gap-1">
                      {m.is_manager && <Pill tone="info">Manager</Pill>}
                      {m.user_id ? (
                        <Pill tone="good" icon={Link2}>
                          Account linked
                        </Pill>
                      ) : (
                        <Pill>No account</Pill>
                      )}
                      {!m.active && <Pill>Inactive</Pill>}
                      {m.active && !inTerm(m) && <Pill tone="warn">Outside term</Pill>}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Term:{" "}
                      {m.term_start || m.term_end
                        ? `${fmt(m.term_start)} – ${fmt(m.term_end)}`
                        : "Open-ended"}
                    </p>
                    <dl className="grid grid-cols-3 gap-1 border-t border-border pt-2 text-xs">
                      <div>
                        <dt className="text-muted-foreground">Attendance</dt>
                        <dd className="m-0 font-medium tabular-nums">
                          {a?.meetings ? `${a.present}/${a.meetings}` : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Votes</dt>
                        <dd className="m-0 font-medium tabular-nums">{a?.votes ?? 0}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Open actions</dt>
                        <dd className="m-0 font-medium tabular-nums">
                          {a?.open_actions ?? 0}
                          {a?.overdue_actions ? ` (${a.overdue_actions} overdue)` : ""}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : board.members.length ? (
          <div className="overflow-x-auto">
            <table className="table-stack w-full text-sm">
              <caption className="sr-only">
                Committee members and their activity in {period}
              </caption>
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">Term</th>
                  <th className="py-2 pr-3 font-medium">Attendance ({period})</th>
                  <th className="py-2 pr-3 font-medium">Votes</th>
                  <th className="py-2 pr-3 font-medium">Open actions</th>
                  <th className="py-2 font-medium">
                    <span className="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {board.members.map((m) => {
                  const a = activity.get(m.id);
                  return (
                    <tr key={m.id} className={m.active ? "" : "text-muted-foreground"}>
                      <td className="py-2 pr-3">
                        <span className="font-medium">{m.name}</span>
                        {m.title && (
                          <span className="block text-xs text-muted-foreground">{m.title}</span>
                        )}
                        <span className="mt-0.5 flex flex-wrap gap-1">
                          {m.is_manager && <Pill tone="info">Manager</Pill>}
                          {m.user_id ? (
                            <Pill tone="good" icon={Link2}>
                              Account linked
                            </Pill>
                          ) : (
                            <Pill>No account</Pill>
                          )}
                          {!m.active && <Pill>Inactive</Pill>}
                        </span>
                      </td>
                      <td className="py-2 pr-3">{ROLE_LABEL[m.role]}</td>
                      <td className="py-2 pr-3 text-xs">
                        {m.term_start || m.term_end
                          ? `${fmt(m.term_start)} – ${fmt(m.term_end)}`
                          : "Open-ended"}
                        {m.active && !inTerm(m) && (
                          <span className="mt-1 block">
                            <Pill tone="warn">Outside term</Pill>
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {a?.meetings ? `${a.present}/${a.meetings}` : "—"}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{a?.votes ?? 0}</td>
                      <td className="py-2 pr-3 tabular-nums">
                        {a?.open_actions ?? 0}
                        {a?.overdue_actions ? (
                          <Pill tone="bad" className="ml-1">
                            {a.overdue_actions} overdue
                          </Pill>
                        ) : null}
                      </td>
                      <td className="py-2 text-right">
                        {board.access.manager && (
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${m.name}`}
                            onClick={() => setEdit(m)}
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No members yet">
            Add a chair, voting members and a secretary to start.
          </Empty>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Chairs and voting members vote; secretaries and observers never do. A member who requested
          an item is recused from it automatically. Members act from their own account once it is
          linked.
        </p>
      </Card>
      {board.access.manager && (
        <Card title="Committee rules" id="committee-rules">
          <GovRulesForm />
        </Card>
      )}
      <MemberDialog
        board={board}
        member={edit === "new" ? null : edit}
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
      />
    </div>
  );
}

function MemberDialog({
  board,
  member,
  open,
  onOpenChange,
}: {
  board: GovBoard;
  member: GovMember | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { run, busy } = useGovMutate();
  const staff = useServerFn(listStaff);
  const blank = {
    name: "",
    title: "",
    role: "member" as GovRole,
    is_manager: false,
    term_start: "",
    term_end: "",
    active: true,
    user_id: "",
  };
  const [f, setF] = useState(blank);
  const [email, setEmail] = useState("");
  useEffect(() => {
    if (!open) return;
    setEmail("");
    setF(
      member
        ? {
            name: member.name,
            title: member.title,
            role: member.role,
            is_manager: member.is_manager,
            term_start: member.term_start ?? "",
            term_end: member.term_end ?? "",
            active: member.active,
            user_id: member.user_id ?? "",
          }
        : blank,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member]);
  const admin = board.access.admin;
  const found = useQuery({
    queryKey: ["gov-staff-search", email],
    queryFn: () => staff({ data: { search: email.trim(), pageSize: 8 } }),
    enabled: admin && open && email.trim().length >= 3,
    retry: false,
  });
  const termErr =
    f.term_start && f.term_end && f.term_end < f.term_start
      ? "The term cannot end before it starts."
      : "";
  const save = async () => {
    const r = await run(
      {
        op: "member_save",
        id: member?.id ?? null,
        p: {
          name: f.name.trim(),
          title: f.title.trim(),
          role: f.role,
          term_start: f.term_start,
          term_end: f.term_end,
          active: f.active,
          ...(admin ? { is_manager: f.is_manager, user_id: f.user_id } : {}),
        },
      },
      member ? "Member updated" : "Member added",
    );
    if (r !== false) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{member ? `Edit ${member.name}` : "Add a committee member"}</DialogTitle>
          <DialogDescription>Changes are recorded in the audit log.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Name">
            <input
              className={fieldClass}
              maxLength={120}
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </Field>
          <Field label="Job title">
            <input
              className={fieldClass}
              maxLength={120}
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </Field>
          <Field label="Role">
            <select
              className={fieldClass}
              value={f.role}
              onChange={(e) => setF({ ...f, role: e.target.value as GovRole })}
            >
              {Object.entries(ROLE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Term starts">
              <input
                type="date"
                className={fieldClass}
                value={f.term_start}
                onChange={(e) => setF({ ...f, term_start: e.target.value })}
              />
            </Field>
            <Field label="Term ends">
              <input
                type="date"
                className={fieldClass}
                value={f.term_end}
                aria-invalid={!!termErr}
                onChange={(e) => setF({ ...f, term_end: e.target.value })}
              />
            </Field>
          </div>
          {termErr && <p className="text-sm text-destructive">{termErr}</p>}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.active}
              onChange={(e) => setF({ ...f, active: e.target.checked })}
            />{" "}
            Active
          </label>
          {admin ? (
            <>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={f.is_manager}
                  onChange={(e) => setF({ ...f, is_manager: e.target.checked })}
                />
                <span>
                  Committee manager
                  <span className="block text-xs text-muted-foreground">
                    Can add items, members, meetings, exceptions and targets.
                  </span>
                </span>
              </label>
              <Field
                label="Linked account"
                hint="Search by email (at least 3 characters). Members vote from their own account."
              >
                <input
                  className={fieldClass}
                  value={email}
                  placeholder="name@company.com"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              {f.user_id && (
                <p className="flex items-center gap-2 text-sm">
                  Linked
                  {found.data?.users.find((u) => u.userId === f.user_id)?.email
                    ? `: ${found.data.users.find((u) => u.userId === f.user_id)?.email}`
                    : ""}
                  <Button size="sm" variant="ghost" onClick={() => setF({ ...f, user_id: "" })}>
                    Unlink
                  </Button>
                </p>
              )}
              {found.data && email.trim().length >= 3 && (
                <ul className="space-y-1 text-sm">
                  {found.data.users.map((u) => (
                    <li key={u.userId}>
                      <Button
                        size="sm"
                        variant={f.user_id === u.userId ? "default" : "outline"}
                        onClick={() => setF({ ...f, user_id: u.userId })}
                      >
                        {u.email}
                      </Button>
                    </li>
                  ))}
                  {!found.data.users.length && (
                    <li className="text-muted-foreground">No account matches.</li>
                  )}
                </ul>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              An administrator links accounts and grants the manager role.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy || !f.name.trim() || !!termErr} onClick={() => void save()}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
