import { useI18n } from "@/lib/i18n";
import { useState, useEffect } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  listAdminActions,
  decideAdminAction,
  type AdminActionRow,
} from "@/lib/admin-actions.functions";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "./ConfirmDialog";
import { formatDateTime } from "@/lib/format-date";

export function PendingAdminActions() {
  const { tx } = useI18n();
  const list = useServerFn(listAdminActions),
    decide = useServerFn(decideAdminAction);
  const { user } = useAuth();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const [rows, setRows] = useState<AdminActionRow[]>([]),
    [message, setMessage] = useState("");
  useEffect(() => {
    void list()
      .then(setRows)
      .catch(() =>
        setMessage(
          tx("Account approvals are not enabled yet. Existing accounts remain unchanged."),
        ),
      );
  }, [list, tx]);
  async function act(row: AdminActionRow, approve: boolean, retry = false) {
    if (
      !(await confirm(
        tx("{verb} {action} for account {target}? Cancel keeps it unchanged.", {
          verb: retry ? tx("Retry") : approve ? tx("Approve") : tx("Reject"),
          action: row.action,
          target: row.target_user,
        }),
      ))
    )
      return;
    const r = await decide({ data: { id: row.id, approve, retry } }).catch(() => ({
      ok: false,
      error: "error",
    }));
    setMessage(
      r.error === "deletion_disabled"
        ? "Approved for review only. Account deletion is disabled."
        : r.ok
          ? "Decision saved."
          : "Not completed. The request remains available for review; do not assume the account changed.",
    );
    await list()
      .then(setRows)
      .catch(() => setMessage("Could not reload approvals."));
  }
  return (
    <section className="mt-6 border-t border-border pt-4">
      <h3 className="font-semibold text-foreground">{tx("Admin account approvals")}</h3>
      {confirmationDialog}
      {message && (
        <p role="status" className="mt-2 text-sm text-muted-foreground">
          {message}
        </p>
      )}
      <ul className="mt-3 space-y-3">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3"
          >
            <div className="min-w-0 text-sm text-foreground">
              <p className="break-words">
                {row.action}
                {row.new_role ? ` → ${row.new_role}` : ""} · {row.target_user}
              </p>
              <p className="text-muted-foreground">
                {tx("{status} · expires {v}", {
                  status: row.status,
                  v: formatDateTime(row.expires_at),
                })}
              </p>
            </div>
            {user?.id !== row.target_user &&
              user?.id !== row.requested_by &&
              row.status === "pending" && (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void act(row, true)}>
                    {tx("Approve")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void act(row, false)}>
                    {tx("Reject")}
                  </Button>
                </div>
              )}
            {row.status === "failed" && (
              <p className="text-sm text-muted-foreground">
                {tx("Execution needs operator review. The account may already have changed.")}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
