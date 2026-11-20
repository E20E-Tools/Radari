import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link2, Pencil, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/analyze/AnalyzePage";
import { ROLE_LABELS, ROLE_RIGHTS, type CommitteeMember, type MemberRole } from "@/lib/committee";
import { upsertCommitteeMember } from "@/lib/committee-members.functions";
import { useAuth } from "@/lib/auth";
import { LinkAccountDialog } from "./LinkAccountDialog";
import { committeeHomeQuery, useCommitteeAction } from "./query";
import { Panel, SampleBadge, StatusBadge } from "./ui";
import {
  CommitteeReadinessNotice,
  CommitteeRulesForm,
  CommitteeSetupWizard,
  RemoveSampleMembers,
} from "./CommitteeRules";

const ROLE_TONE = {
  chair: "progress",
  member: "info",
  observer: "neutral",
  secretary: "neutral",
} as const;

export function MembersPage() {
  const { tl, tx } = useI18n();
  const { data } = useSuspenseQuery(committeeHomeQuery());
  const { isAdmin } = useAuth();
  const [editing, setEditing] = useState<CommitteeMember | "new" | null>(null);
  const [linking, setLinking] = useState<CommitteeMember | null>(null);
  const samples = data.members.filter((m) => m.isSample).length;
  return (
    <div className="space-y-6">
      {data.rules.voting === 0 ? (
        <CommitteeSetupWizard />
      ) : (
        <CommitteeReadinessNotice rules={data.rules} showLink={false} />
      )}
      <Panel id="mb-roles" title={tx("Who can do what")}>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {(Object.keys(ROLE_LABELS) as MemberRole[]).map((r) => (
            <li key={r} className="rounded-lg border border-border p-3">
              <StatusBadge tone={ROLE_TONE[r]}>{tl(ROLE_LABELS[r])}</StatusBadge>
              <p className="mt-2 text-sm text-foreground">{tl(ROLE_RIGHTS[r])}</p>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          {tx(
            "Administrators and committee managers run this section and record everything on the committee's behalf. Radar editors apply approved changes to the radar. Committee managers are granted by administrators in Settings → People.",
          )}
        </p>
      </Panel>

      <CommitteeRulesForm initial={data.rules} />

      {!data.rules.noticesReleased && (
        <p
          role="note"
          className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-foreground"
        >
          {tx(
            "Linked members vote and declare conflicts from their own account on the My committee votes page. In-app notices to members (circulation votes, overdue follow-ups) are on hold until the owner releases them; nothing is sent by email.",
          )}
        </p>
      )}

      <Panel
        id="mb-list"
        title={tx("Members ({length})", { length: data.members.length })}
        actions={
          <div className="flex flex-wrap gap-2">
            <RemoveSampleMembers count={samples} />
            <Button size="sm" onClick={() => setEditing("new")}>
              <UserPlus aria-hidden="true" /> {tx("Add member")}
            </Button>
          </div>
        }
      >
        {data.members.length ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tx("Name")}</TableHead>
                  <TableHead>{tx("Role")}</TableHead>
                  <TableHead>{tx("Email")}</TableHead>
                  <TableHead>{tx("Account")}</TableHead>
                  <TableHead>{tx("Status")}</TableHead>
                  <TableHead>
                    <span className="sr-only">{tx("Edit")}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.members.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">{m.fullName}</span>
                        {m.isSample && <SampleBadge />}
                      </span>
                      {m.jobTitle && (
                        <span className="block text-xs text-muted-foreground">{m.jobTitle}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={ROLE_TONE[m.role]}>{tl(ROLE_LABELS[m.role])}</StatusBadge>
                    </TableCell>
                    <TableCell className="text-muted-foreground" dir="ltr">
                      {m.email || "—"}
                    </TableCell>
                    <TableCell>
                      <span className="flex flex-wrap items-center gap-2">
                        <StatusBadge tone={m.userId ? "info" : "neutral"}>
                          {m.userId ? tx("Linked") : tx("Not linked")}
                        </StatusBadge>
                        {isAdmin && !m.isSample && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2"
                            aria-label={tx("Link account of {fullName}", { fullName: m.fullName })}
                            onClick={() => setLinking(m)}
                          >
                            <Link2 aria-hidden="true" className="size-4" />
                            {m.userId ? tx("Change") : tx("Link")}
                          </Button>
                        )}
                      </span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={m.active ? "success" : "neutral"}>
                        {m.active ? tx("Active") : tx("Inactive")}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="text-end">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        aria-label={tx("Edit {fullName}", { fullName: m.fullName })}
                        onClick={() => setEditing(m)}
                      >
                        <Pencil aria-hidden="true" className="size-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <EmptyState
            title={tx("No members yet")}
            body={tx("Add the chair and the members who vote, a secretary and any observers.")}
            action={<Button onClick={() => setEditing("new")}>{tx("Add the first member")}</Button>}
          />
        )}
      </Panel>
      <MemberDialog member={editing} onClose={() => setEditing(null)} />
      <LinkAccountDialog member={linking} onClose={() => setLinking(null)} />
    </div>
  );
}

const BLANK_MEMBER = {
  fullName: "",
  jobTitle: "",
  email: "",
  active: true,
  role: "member" as MemberRole,
};

function MemberDialog({
  member,
  onClose,
}: {
  member: CommitteeMember | "new" | null;
  onClose: () => void;
}) {
  const { tl, tx } = useI18n();
  const save = useServerFn(upsertCommitteeMember);
  const { run, busy } = useCommitteeAction();
  const [f, setF] = useState(BLANK_MEMBER);
  useEffect(() => {
    if (member === "new") setF(BLANK_MEMBER);
    else if (member)
      setF({
        fullName: member.fullName,
        jobTitle: member.jobTitle,
        email: member.email,
        active: member.active,
        role: member.role,
      });
  }, [member]);
  const email = f.email.trim();
  const valid = f.fullName.trim() && (!email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email));
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{member === "new" ? tx("Add member") : tx("Edit member")}</DialogTitle>
          <DialogDescription>
            {tx(
              "The email is optional. It is used for minutes and to show members their own to-dos when they sign in.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          id="member-form"
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(
              () => save({ data: { id: member && member !== "new" ? member.id : null, ...f } }),
              member === "new" ? "Member added" : "Member saved",
            );
            if (r) onClose();
          }}
        >
          <label className="text-sm">
            {tx("Full name")}
            <Input
              className="mt-1"
              required
              maxLength={120}
              value={f.fullName}
              onChange={(e) => setF({ ...f, fullName: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {tx("Job title")}
            <Input
              className="mt-1"
              maxLength={120}
              value={f.jobTitle}
              onChange={(e) => setF({ ...f, jobTitle: e.target.value })}
            />
          </label>
          <label className="text-sm sm:col-span-2">
            {tx("Email (optional)")}
            <Input
              className="mt-1"
              type="email"
              dir="ltr"
              maxLength={254}
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
            />
          </label>
          <fieldset className="sm:col-span-2">
            <legend className="text-sm">{tx("Role")}</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {(Object.keys(ROLE_LABELS) as MemberRole[]).map((r) => (
                <label
                  key={r}
                  className={`flex cursor-pointer gap-2 rounded-lg border p-2 text-sm ${f.role === r ? "border-primary bg-primary/5" : "border-border"}`}
                >
                  <input
                    type="radio"
                    name="member-role"
                    className="mt-1 accent-primary"
                    checked={f.role === r}
                    onChange={() => setF({ ...f, role: r })}
                  />
                  <span>
                    <span className="font-medium text-foreground">{tl(ROLE_LABELS[r])}</span>
                    <span className="block text-xs text-muted-foreground">
                      {tl(ROLE_RIGHTS[r])}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <Checkbox
              checked={f.active}
              onCheckedChange={(v) => setF({ ...f, active: v === true })}
            />{" "}
            {tx("Active member")}
          </label>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tx("Cancel")}
          </Button>
          <Button type="submit" form="member-form" disabled={busy || !valid}>
            {tx("Save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
