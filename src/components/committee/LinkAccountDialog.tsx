import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CommitteeMember } from "@/lib/committee";
import { linkCommitteeMember, searchCommitteeLinkUsers } from "@/lib/committee-members.functions";
import { useI18n } from "@/lib/i18n";
import { useCommitteeAction, errText } from "./query";

/** Admin only: link a committee member to a user account so they vote and declare conflicts themselves. */
export function LinkAccountDialog({
  member,
  onClose,
}: {
  member: CommitteeMember | null;
  onClose: () => void;
}) {
  const { tx, tl } = useI18n();
  const search = useServerFn(searchCommitteeLinkUsers);
  const link = useServerFn(linkCommitteeMember);
  const { run, busy } = useCommitteeAction();
  const [q, setQ] = useState("");
  const [users, setUsers] = useState<{ userId: string; email: string }[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setQ(member?.email ?? "");
    setUsers([]);
    setPicked(null);
    setErr("");
  }, [member]);
  const find = async () => {
    setErr("");
    try {
      setUsers(await search({ data: { search: q.trim() } }));
    } catch (e) {
      setErr(tl(errText(e)));
    }
  };
  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tx("Link a user account")}</DialogTitle>
          <DialogDescription>
            {tx(
              "{fullName} will vote and declare conflicts of interest from this account. Only their own vote; the secretary can still record votes for members who are not linked.",
              { fullName: member?.fullName ?? "" },
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void find();
          }}
        >
          <label className="min-w-0 flex-1 text-sm">
            <span className="sr-only">{tx("Search accounts by email")}</span>
            <Input
              dir="ltr"
              placeholder={tx("Search accounts by email")}
              value={q}
              maxLength={120}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <Button type="submit" variant="outline">
            <Search aria-hidden="true" /> {tx("Search")}
          </Button>
        </form>
        {err && (
          <p role="alert" className="text-sm text-destructive">
            {err}
          </p>
        )}
        {users.length > 0 && (
          <fieldset className="max-h-56 overflow-y-auto rounded-lg border border-border p-2">
            <legend className="sr-only">{tx("Accounts")}</legend>
            {users.map((u) => (
              <label key={u.userId} className="flex items-center gap-2 rounded p-1.5 text-sm">
                <input
                  type="radio"
                  name="link-user"
                  className="accent-primary"
                  checked={picked === u.userId}
                  onChange={() => setPicked(u.userId)}
                />
                <span dir="ltr" className="min-w-0 truncate">
                  {u.email}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <DialogFooter className="gap-2">
          {member?.userId && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                const r = await run(
                  () => link({ data: { memberId: member.id, userId: null } }),
                  "Account unlinked",
                );
                if (r) onClose();
              }}
            >
              {tx("Unlink")}
            </Button>
          )}
          <Button
            disabled={busy || !picked || !member}
            onClick={async () => {
              if (!member || !picked) return;
              const r = await run(
                () => link({ data: { memberId: member.id, userId: picked } }),
                "Account linked",
              );
              if (r) onClose();
            }}
          >
            {tx("Link account")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
