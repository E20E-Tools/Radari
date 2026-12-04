import { riyadhToday } from "@/lib/riyadh-date";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SettingsCard, settingsInput } from "@/components/manage/settings-ui";
import { useI18n } from "@/lib/i18n";
import { getReviewCover, setReviewCover } from "@/lib/review-cover.functions";

/** "While I'm away": requests assigned to me go to a backup administrator for those dates. */
export function ReviewCoverCard() {
  const { tx, tl } = useI18n();
  const load = useServerFn(getReviewCover);
  const save = useServerFn(setReviewCover);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["review-cover"], queryFn: () => load() });
  const today = riyadhToday();
  const [f, setF] = useState({ backupId: "", startsOn: today, endsOn: today, note: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data?.cover) setF(q.data.cover);
  }, [q.data]);
  if (!q.data) return null;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await qc.invalidateQueries({ queryKey: ["review-cover"] });
    } catch (e) {
      toast.error(e instanceof Error ? tl(e.message) : tx("Could not save."));
    } finally {
      setBusy(false);
    }
  };
  const active = q.data.cover && today >= q.data.cover.startsOn && today <= q.data.cover.endsOn;
  return (
    <SettingsCard
      layout="stack"
      title={tx("While you are away")}
      description={tx(
        "Requests assigned to you go to a backup administrator for these dates. Open requests move to them when the cover starts.",
      )}
    >
      {q.data.admins.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {tx("There is no other active administrator to act as backup.")}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            {tx("Backup")}
            <select
              className={settingsInput}
              value={f.backupId}
              onChange={(e) => setF({ ...f, backupId: e.target.value })}
            >
              <option value="">{tx("Choose an administrator")}</option>
              {q.data.admins.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.email}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {tx("From")}
            <input
              type="date"
              className={settingsInput}
              value={f.startsOn}
              onChange={(e) => setF({ ...f, startsOn: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {tx("Until")}
            <input
              type="date"
              className={settingsInput}
              value={f.endsOn}
              min={f.startsOn}
              onChange={(e) => setF({ ...f, endsOn: e.target.value })}
            />
          </label>
        </div>
      )}
      {q.data.cover && (
        <p className="text-sm text-muted-foreground">
          {active ? tx("Cover is active now.") : tx("Cover is scheduled.")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !f.backupId}
          onClick={() => void run(() => save({ data: f }), tx("Backup reviewer saved"))}
        >
          {tx("Save")}
        </Button>
        {q.data.cover && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void run(() => save({ data: { clear: true } }), tx("Cover ended"))}
          >
            {tx("End cover")}
          </Button>
        )}
      </div>
    </SettingsCard>
  );
}
