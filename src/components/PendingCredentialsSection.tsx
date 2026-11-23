import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useI18n } from "@/lib/i18n";
import { PendingAdminActions } from "./PendingAdminActions";
import {
  decideCredentialRequest,
  listCredentialRequests,
  type CredentialRequest,
} from "@/lib/credential-requests.functions";
import { SettingsCard } from "@/components/manage/settings-ui";
import { formatDateTime } from "@/lib/format-date";

const ERR: Record<string, [string, string]> = {
  self: [
    "The requester and the affected admin cannot approve.",
    "The requester and the affected admin cannot approve.",
  ],
  expired: ["This request expired.", "This request expired."],
  not_pending: ["Already decided.", "Already decided."],
  email_failed: [
    "Approved, but the reset email could not be sent.",
    "Approved, but the reset email could not be sent.",
  ],
};

/** Four-eyes queue for changes to another admin's email or password. */
export function PendingCredentialsSection() {
  const { tx } = useI18n();
  const { confirm, confirmationDialog } = useConfirmDialog();
  const list = useServerFn(listCredentialRequests);
  const decide = useServerFn(decideCredentialRequest);
  const [rows, setRows] = useState<CredentialRequest[]>([]);
  const [msg, setMsg] = useState("");
  const load = useCallback(
    () =>
      list()
        .then(setRows)
        .catch(() => setRows([])),
    [list],
  );
  useEffect(() => {
    load();
  }, [load]);

  const act = async (r: CredentialRequest, approve: boolean) => {
    const what =
      r.action === "email"
        ? tx("change {targetEmail}'s email to {newEmail}", {
            targetEmail: r.targetEmail,
            newEmail: r.newEmail ?? "",
          })
        : tx("send a password-reset link to {targetEmail}", { targetEmail: r.targetEmail });
    const ok = await confirm(
      approve
        ? tx("Approve: {what}? All of that account's sessions will end. Cancel keeps it pending.", {
            what,
          })
        : tx("Reject: {what}? Cancel keeps it pending.", { what }),
    );
    if (!ok) return;
    setMsg("");
    const res = await decide({ data: { id: r.id, approve } }).catch(() => ({
      ok: false,
      error: "error",
    }));
    const e = res.error ? ERR[res.error] : undefined;
    setMsg(res.ok ? tx("Done") : e ? (e?.[0] ?? "") : tx("Could not complete."));
    load();
  };

  return (
    <SettingsCard
      layout="stack"
      icon={KeyRound}
      title={tx("Pending credential changes")}
      description={
        <>
          {tx(
            "Changing another admin's email or password needs approval from a different admin within 24 hours.",
          )}
        </>
      }
    >
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{tx("No pending requests.")}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm"
            >
              <div className="min-w-0">
                <div className="font-medium text-foreground break-words">
                  {r.action === "email"
                    ? tx("Email {targetEmail} → {newEmail}", {
                        targetEmail: r.targetEmail,
                        newEmail: r.newEmail ?? "",
                      })
                    : tx("Password reset for {targetEmail}", { targetEmail: r.targetEmail })}
                </div>
                <div className="text-muted-foreground break-words">
                  {tx("Requested by {requesterEmail} · expires", {
                    requesterEmail: r.requesterEmail,
                  })}{" "}
                  {formatDateTime(r.expiresAt)}
                </div>
              </div>
              {r.mine || r.aboutMe ? (
                <span className="text-xs text-muted-foreground">
                  {tx("Waiting for another admin")}
                </span>
              ) : (
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => act(r, true)}>
                    {tx("Approve")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => act(r, false)}>
                    {tx("Reject")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {msg && (
        <p className="mt-2 text-sm text-foreground" role="status">
          {msg}
        </p>
      )}
      {confirmationDialog}
      <PendingAdminActions />
    </SettingsCard>
  );
}
