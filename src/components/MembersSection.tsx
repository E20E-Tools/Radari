import { useConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Pencil, Trash2, X } from "lucide-react";
import { listMembers, updateMember, deleteMember, type Member } from "@/lib/members.functions";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { pageCount, roleErrorText, type RoleError } from "@/lib/roles";
import { SettingsCard } from "@/components/manage/settings-ui";
import { formatDateTime } from "@/lib/format-date";

const ROLE: Record<string, [string, string]> = {
  admin: ["Full admin", "Full admin"],
  editor: ["Modify", "Modify"],
  viewer: ["Read only", "Read only"],
};

export function MembersSection() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const { tx } = useI18n();
  const load = useServerFn(listMembers);
  const [rows, setRows] = useState<Member[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<{ userId: string; email: string; role: string } | null>(
    null,
  );
  const update = useServerFn(updateMember);
  const remove = useServerFn(deleteMember);
  const { user } = useAuth();

  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const PAGE = 25;
  const refresh = () =>
    load({ data: { search: q, page, pageSize: PAGE } })
      .then((r) => {
        setRows(r.members);
        setTotal(r.total);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Error"));
  useEffect(() => {
    const t = setTimeout(() => void refresh(), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, q, page]);

  const errText = (e?: string) =>
    e === "self"
      ? "You can't delete your own account or remove your own admin access."
      : e && e in roleErrorText
        ? roleErrorText[e as RoleError]
        : (e ?? "Error");

  async function saveEdit() {
    if (!editing) return;
    setError("");
    const r = await update({
      data: {
        userId: editing.userId,
        email: editing.email.trim(),
        role: editing.role as Member["role"],
      },
    });
    if (!r.ok) return setError(errText(r.error));
    setEditing(null);
    setNotice(
      r.pending
        ? tx(
            "The change for {email} awaits independent approval. The account has not been changed.",
            { email: editing.email },
          )
        : tx("Updated {email}.", { email: editing.email }),
    );
    void refresh();
  }

  async function del(m: Member) {
    if (
      !(await confirm(
        tx(
          "Permanently delete {email} and remove their access? Radar technologies and change history stay unchanged. Account deletion cannot be undone. Cancel keeps the account unchanged.",
          { email: m.email },
        ),
      ))
    )
      return;
    setError("");
    const r = await remove({ data: { userId: m.userId } });
    if (!r.ok) return setError(errText(r.error));
    if (r.pending) {
      setNotice(
        tx(
          "Deletion requested for {email}; independent review is required. No account was deleted.",
          { email: m.email },
        ),
      );
      return;
    }
    setNotice(
      tx(
        "{email} was deleted. The radar's technologies and the changes-over-time history are unchanged — only the account and its access were removed.",
        { email: m.email },
      ),
    );
    void refresh();
  }

  const fmt = (d: string | null) => (d ? formatDateTime(d) : "—");
  const shown = rows ?? [];

  return (
    <SettingsCard
      layout="stack"
      title={
        <>
          {tx("Activity per person")}{" "}
          {rows && <span className="text-sm font-normal text-muted-foreground">({total})</span>}
        </>
      }
      actions={
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder={tx("Search by email…")}
          aria-label={tx("Search registered visitors by email")}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground"
        />
      }
    >
      {confirmationDialog}
      {notice && (
        <div
          role="status"
          className="mt-3 flex items-start justify-between gap-3 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-foreground"
        >
          <span>{notice}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={tx("Dismiss notice")}
            onClick={() => setNotice("")}
            type="button"
          >
            <X className="size-4" />
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
      {!rows && !error && <p className="mt-4 text-sm text-muted-foreground">…</p>}
      {rows && (
        <div className="mt-4 overflow-x-auto">
          <table className="table-stack w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="p-2 text-start">{tx("Email")}</th>
                <th className="p-2 text-start">{tx("Access")}</th>
                <th className="p-2 text-start">{tx("Registered")}</th>
                <th className="p-2 text-start">{tx("Last sign-in")}</th>
                <th className="p-2 text-start">{tx("Sign-ins")}</th>
                <th className="p-2 text-start">{tx("Edits")}</th>
                <th className="p-2 text-start">{tx("Assistant questions")}</th>
                <th className="p-2 text-start">{tx("Last activity")}</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.userId} className="border-t border-border text-foreground">
                  {editing?.userId === r.userId ? (
                    <>
                      <td className="p-2">
                        <input
                          dir="ltr"
                          aria-label={tx("Account email for {email}", { email: r.email })}
                          className="w-48 rounded-md border border-border bg-background px-2 py-1 text-sm"
                          value={editing.email}
                          onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                        />
                      </td>
                      <td className="p-2">
                        <select
                          aria-label={tx("Account role for {email}", { email: r.email })}
                          className="rounded-md border border-border bg-background px-2 py-1 text-sm"
                          value={editing.role}
                          onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                        >
                          {Object.entries(ROLE).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v?.[0] ?? ""}
                            </option>
                          ))}
                        </select>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="p-2">{r.email}</td>
                      <td className="p-2">{(ROLE[r.role]?.[0] ?? "") || r.role}</td>
                    </>
                  )}
                  <td className="whitespace-nowrap p-2 text-muted-foreground">
                    {fmt(r.createdAt)}
                  </td>
                  <td className="whitespace-nowrap p-2 text-muted-foreground">
                    {fmt(r.lastSignIn)}
                  </td>
                  <td className="p-2">{r.signIns}</td>
                  <td className="p-2">{r.edits}</td>
                  <td className="p-2">{r.questions}</td>
                  <td className="whitespace-nowrap p-2 text-muted-foreground">
                    {fmt(r.lastActivity)}
                  </td>
                  <td className="whitespace-nowrap p-2">
                    {editing?.userId === r.userId ? (
                      <span className="flex gap-1">
                        <Button
                          variant="default"
                          size="default"
                          onClick={() => void saveEdit()}
                          type="button"
                        >
                          {tx("Save")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditing(null)}
                          type="button"
                        >
                          {tx("Cancel")}
                        </Button>
                      </span>
                    ) : (
                      <span className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={tx("Edit {email}", { email: r.email })}
                          onClick={async () =>
                            setEditing({ userId: r.userId, email: r.email, role: r.role })
                          }
                          type="button"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        {r.userId !== user?.id && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive"
                            aria-label={tx("Delete {email}", { email: r.email })}
                            onClick={() => void del(r)}
                            type="button"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex items-center justify-end gap-2 text-xs text-muted-foreground">
            <span>
              {page}/{pageCount(total, PAGE)}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
              type="button"
            >
              {tx("Prev")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pageCount(total, PAGE)}
              onClick={() => setPage(page + 1)}
              type="button"
            >
              {tx("Next")}
            </Button>
          </div>
        </div>
      )}
    </SettingsCard>
  );
}
