import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SettingRow, SettingsActions, SettingsCard } from "@/components/manage/settings-ui";
import { settingsChanges, useUnsavedForm } from "@/components/manage/unsaved-context";
import { useI18n } from "@/lib/i18n";
import { saveRequestSla } from "@/lib/request-sla.functions";
import { DEFAULT_SLA, SLA_BOUNDS, validSla, type SlaTargets } from "@/lib/request-sla";
import { requestSlaQueryKey, useRequestSla } from "./use-request-sla";

const control =
  "w-24 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";

/** Settings → Requests: response-time targets per stage in Saudi working days (Sun–Thu). */
export function RequestSlaSettings() {
  const { tx } = useI18n();
  const saved = useRequestSla();
  const qc = useQueryClient();
  const save = useServerFn(saveRequestSla);
  const [draft, setDraft] = useState<SlaTargets>(saved ?? DEFAULT_SLA);
  const [busy, setBusy] = useState(false);
  // Re-sync only when the saved targets change (a holiday edit must not reset an unsaved draft).
  const savedKey = saved
    ? `${saved.submitted}/${saved.inReview}/${saved.committee}/${saved.dueSoon}`
    : "";
  useEffect(() => {
    if (saved) setDraft(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the target values only
  }, [savedKey]);
  const base = saved ?? DEFAULT_SLA;
  const dirty = (Object.keys(SLA_BOUNDS) as (keyof typeof SLA_BOUNDS)[]).some(
    (k) => base[k] !== draft[k],
  );
  const valid = validSla(draft);
  const doSave = async () => {
    if (!valid) {
      toast.error(tx("Enter whole numbers within the allowed ranges."));
      return false;
    }
    setBusy(true);
    try {
      const next = await save({ data: draft });
      qc.setQueryData(requestSlaQueryKey, next);
      toast.success(tx("Response-time targets saved."));
      return true;
    } catch {
      toast.error(tx("Couldn't save the response-time targets."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const shellOwnsSave = useUnsavedForm("request-sla", {
    label: tx("Response-time targets"),
    dirty,
    busy,
    save: doSave,
    discard: () => setDraft(base),
    changes: settingsChanges(
      base,
      draft,
      {
        submitted: "Submitted target",
        inReview: "In-review target",
        committee: "Committee target",
        dueSoon: "Due-soon threshold",
      },
      (key) => setDraft((current) => ({ ...current, [key]: base[key] })),
    ),
  });
  if (!saved) return null;
  const field = (k: keyof typeof SLA_BOUNDS, label: string, hint: string) => (
    <SettingRow label={label} hint={hint} htmlFor={`sla-${k}`}>
      <span className="flex items-center gap-2">
        <input
          id={`sla-${k}`}
          type="number"
          inputMode="numeric"
          min={SLA_BOUNDS[k][0]}
          max={SLA_BOUNDS[k][1]}
          step={1}
          className={control}
          value={Number.isFinite(draft[k]) ? draft[k] : ""}
          aria-invalid={!validSla({ ...DEFAULT_SLA, [k]: draft[k] })}
          onChange={(e) => setDraft({ ...draft, [k]: e.target.valueAsNumber })}
        />
        <span className="text-sm text-muted-foreground">{tx("working days")}</span>
      </span>
    </SettingRow>
  );
  return (
    <SettingsCard
      id="request-sla"
      title={tx("Response-time targets")}
      description={tx(
        "Requesters see these targets on their request. Working days are Sunday–Thursday (Riyadh time), minus the public holidays below.",
      )}
    >
      {field(
        "submitted",
        tx("Submitted → first review"),
        tx("From submission until a reviewer first responds ({min}–{max}).", {
          min: SLA_BOUNDS.submitted[0],
          max: SLA_BOUNDS.submitted[1],
        }),
      )}
      {field(
        "inReview",
        tx("In review → decision"),
        tx("From the first review until the decision ({min}–{max}).", {
          min: SLA_BOUNDS.inReview[0],
          max: SLA_BOUNDS.inReview[1],
        }),
      )}
      {field(
        "committee",
        tx("Committee → decision"),
        tx("From the committee hand-off until its decision ({min}–{max}).", {
          min: SLA_BOUNDS.committee[0],
          max: SLA_BOUNDS.committee[1],
        }),
      )}
      {field(
        "dueSoon",
        tx("“Due soon” warning"),
        tx("Working days before a target when the chip turns to Due soon ({min}–{max}).", {
          min: SLA_BOUNDS.dueSoon[0],
          max: SLA_BOUNDS.dueSoon[1],
        }),
      )}
      {!shellOwnsSave && (
        <SettingsActions>
          <Button variant="outline" disabled={!dirty || busy} onClick={() => setDraft(base)}>
            {tx("Discard")}
          </Button>
          <Button disabled={!dirty || busy || !valid} onClick={() => void doSave()}>
            {tx("Save")}
          </Button>
        </SettingsActions>
      )}
    </SettingsCard>
  );
}
