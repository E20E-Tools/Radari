import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  getEvaluationReminder,
  previewEvaluationReminder,
  saveEvaluationReminder,
} from "@/lib/evaluation-reminder.functions";
import { validateStaleDays } from "@/lib/evaluation-reminder";
import { SettingsCard, SettingRow } from "./manage/settings-ui";
import { useUnsavedForm } from "./manage/unsaved-context";
import { Input } from "./ui/input";
import { Button } from "./ui/button";

export function EvaluationReminderSettings() {
  const { tl, tx } = useI18n();
  const read = useServerFn(getEvaluationReminder);
  const preview = useServerFn(previewEvaluationReminder);
  const save = useServerFn(saveEvaluationReminder);
  const [days, setDays] = useState(180);
  const [saved, setSaved] = useState(180);
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getEvaluationReminder>> | null>(
    null,
  );
  const [rows, setRows] = useState<Awaited<ReturnType<typeof previewEvaluationReminder>> | null>(
    null,
  );
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load() {
    try {
      setError(false);
      const config = await read();
      setStatus(config);
      setDays(config.staleDays);
      setSaved(config.staleDays);
    } catch {
      setError(true);
    }
  }
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const discard = () => {
    setDays(saved);
    setReason("");
    setRows(null);
  };
  useUnsavedForm("evaluation-reminder", {
    label: "Monthly evaluation reminder",
    dirty: days !== saved,
    save: async () => {
      if (!validateStaleDays(days) || reason.trim().length < 5)
        throw new Error("Enter 30–730 days and a reason of at least five characters");
      await save({ data: { days, reason } });
      setSaved(days);
      setReason("");
      return true;
    },
    discard,
    changes:
      days !== saved
        ? [
            {
              id: "days",
              label: "Days without a change or review",
              before: String(saved),
              after: String(days),
              undo: discard,
            },
          ]
        : [],
  });
  return (
    <SettingsCard
      id="evaluation-reminder"
      title={tx("Monthly evaluation reminder")}
      description={tx(
        "First working day of each month, Asia/Riyadh (Sunday–Thursday, excluding public holidays).",
      )}
    >
      {error ? (
        <div role="alert">
          {tx("Reminder settings could not load.")}{" "}
          <Button variant="outline" onClick={() => void load()}>
            {tx("Retry")}
          </Button>
        </div>
      ) : !status ? (
        <div role="status" className="h-24 animate-pulse bg-muted motion-reduce:animate-none">
          {tx("Loading reminder settings…")}
        </div>
      ) : (
        <>
          <SettingRow
            label={tx("Days without a change or review")}
            hint={tx("Overdue reviews are included regardless of this threshold.")}
          >
            <Input
              type="number"
              min={30}
              max={730}
              aria-label={tx("Days without a change or review")}
              value={days}
              onChange={(e) => {
                setDays(Number(e.target.value));
                setRows(null);
              }}
            />
          </SettingRow>
          {days !== saved && (
            <SettingRow label={tx("Reason")}>
              <Input
                aria-label={tx("Reminder settings reason")}
                value={reason}
                maxLength={1000}
                onChange={(e) => setReason(e.target.value)}
              />
            </SettingRow>
          )}
          <p className="text-sm text-muted-foreground">
            {status.deliveryReleased
              ? tx("Delivery approved")
              : tx(
                  "Live delivery is held pending an approved test account. No reminders are queued.",
                )}
          </p>
          <p className="text-sm">
            {tx("Last run:")}{" "}
            {status.lastRun
              ? `${status.lastRun.at} · ${JSON.stringify(status.lastRun.result)}`
              : tx("Not run")}
          </p>
          <Button
            variant="outline"
            disabled={busy || !validateStaleDays(days)}
            onClick={async () => {
              setBusy(true);
              try {
                setRows(await preview({ data: { days } }));
              } catch {
                toast.error(tx("Could not preview; nothing was sent"));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? tx("Previewing…") : tx("Preview recipients")}
          </Button>
          {rows && (
            <div role="status" className="mt-3 space-y-3">
              <p className="text-sm">
                {tx("{length} recipients · dry run, nothing sent", { length: rows.length })}
              </p>
              {rows.map((r) => (
                <div key={r.userId}>
                  <h3 className="font-medium break-words">{tl(r.label)}</h3>
                  <ul className="space-y-1 text-sm">
                    {r.items.map((i) => (
                      <li key={i.id}>
                        <Link
                          to="/tech/$itemId"
                          params={{ itemId: i.id }}
                          className="text-primary underline"
                        >
                          {i.name}
                        </Link>{" "}
                        · {i.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </SettingsCard>
  );
}
