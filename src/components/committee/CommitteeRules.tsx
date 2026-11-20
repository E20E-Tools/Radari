import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, ArrowRight, Plus, Trash2, UserMinus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirmDialog } from "@/components/use-confirm-dialog";
import { useUnsavedForm } from "@/components/manage/unsaved-context";
import { useAuth } from "@/lib/auth";
import {
  removeSampleMembers,
  saveCommitteeRules,
  setupCommittee,
} from "@/lib/committee-members.functions";
import { saveCommitteeMeetingPrefs } from "@/lib/committee-meetings.functions";
import {
  FIXED_QUORUM_MAX,
  MINUTES_PER_ITEM_MAX,
  PACK_DAYS_MAX,
  MAJORITY_LABELS,
  autoQuorum,
  quorumRequired,
  quorumWarning,
  type CommitteeRules,
  type MajorityRule,
  type QuorumMode,
} from "@/lib/committee-rules";
import type { Cadence } from "@/lib/committee";
import { committeeRulesQuery, errText, useCommitteeAction } from "./query";
import { Panel } from "./ui";
import { field } from "./format";

/** Warning shown wherever a session would be blocked: no voting members, or fewer than the quorum. */
export function CommitteeReadinessNotice({
  rules,
  showLink = true,
}: {
  rules: CommitteeRules;
  showLink?: boolean;
}) {
  const { tx } = useI18n();
  const w = quorumWarning(rules.quorumMode, rules.quorum, rules.voting);
  if (!w) return null;
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-xl border border-warning/60 bg-warning/10 p-4 sm:flex-row sm:items-center"
    >
      <AlertTriangle aria-hidden="true" className="size-5 shrink-0 text-warning" />
      <p className="min-w-0 flex-1 text-sm text-foreground">
        {w === "no_voting_members"
          ? tx(
              "The committee has no active voting members, so sessions can't be opened. Add a chair and voting members first.",
            )
          : tx(
              "The committee quorum is {required} but only {voting} active voting members exist, so sessions can't be opened. Add members or lower the quorum.",
              { required: rules.required, voting: rules.voting },
            )}
      </p>
      {showLink && (
        <Button asChild size="sm" variant="outline">
          <Link to="/manage/committee/members">{tx("Set up members")}</Link>
        </Button>
      )}
    </div>
  );
}

/** Settings overview attention line: shown only while the committee cannot reach its quorum. */
export function CommitteeReadinessKpi() {
  const { tx } = useI18n();
  const { data: rules } = useQuery(committeeRulesQuery());
  if (!rules || rules.ready) return null;
  return (
    <section
      aria-labelledby="ov-committee-quorum"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/60 bg-card p-4"
      data-testid="committee-quorum-kpi"
    >
      <div className="flex items-center gap-3">
        <Users className="size-5 text-warning" aria-hidden="true" />
        <div>
          <h3 id="ov-committee-quorum" className="text-sm font-semibold">
            {tx("Committee quorum")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {rules.voting === 0
              ? tx("The committee has no active voting members, so sessions can't be opened.")
              : tx(
                  "{voting} active voting members, but the quorum is {required}. Sessions can't be opened.",
                  { voting: rules.voting, required: rules.required },
                )}
          </p>
        </div>
      </div>
      <Link
        to="/manage/committee/members"
        className="inline-flex items-center gap-1 text-xs font-medium text-primary"
      >
        {tx("Set up members")} <ArrowRight className="size-3.5" aria-hidden="true" />
      </Link>
    </section>
  );
}

interface RulesDraft {
  cadence: Cadence;
  quorumMode: QuorumMode;
  quorum: string;
  majorityRule: MajorityRule;
  packDays: string;
  minutesPerItem: string;
}
const toDraft = (r: CommitteeRules): RulesDraft => ({
  packDays: String(r.packDays),
  minutesPerItem: String(r.minutesPerItem),
  cadence: r.cadence,
  quorumMode: r.quorumMode,
  quorum: r.quorumMode === "fixed" ? String(r.quorum) : String(Math.max(1, r.required)),
  majorityRule: r.majorityRule,
});

/** Committee quorum (auto majority or fixed) and the majority rule decisions are measured against. */
export function CommitteeRulesForm({
  inSettings = false,
  initial,
}: {
  inSettings?: boolean;
  /** Rules already loaded by the page, shown while the rules query refreshes. */
  initial?: CommitteeRules;
}) {
  const { tl, tx } = useI18n();
  const { data: rules, isError } = useQuery({
    ...committeeRulesQuery(),
    ...(initial ? { placeholderData: initial } : {}),
  });
  const qc = useQueryClient();
  const save = useServerFn(saveCommitteeRules);
  const savePrefs = useServerFn(saveCommitteeMeetingPrefs);
  const [f, setF] = useState<RulesDraft | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (rules) setF(toDraft(rules));
  }, [rules]);
  const base = rules ? toDraft(rules) : null;
  const q = Number(f?.quorum);
  const fixedOk = Number.isInteger(q) && q >= 1 && q <= FIXED_QUORUM_MAX;
  const pd = Number(f?.packDays);
  const mpi = Number(f?.minutesPerItem);
  const packOk = Number.isInteger(pd) && pd >= 0 && pd <= PACK_DAYS_MAX;
  const mpiOk = Number.isInteger(mpi) && mpi >= 1 && mpi <= MINUTES_PER_ITEM_MAX;
  const valid = !!f && (f.quorumMode === "auto" || fixedOk) && packOk && mpiOk;
  const prefsDirty =
    !!f && !!base && (f.packDays !== base.packDays || f.minutesPerItem !== base.minutesPerItem);
  const dirty =
    !!f &&
    !!base &&
    (prefsDirty ||
      f.cadence !== base.cadence ||
      f.quorumMode !== base.quorumMode ||
      f.majorityRule !== base.majorityRule ||
      (f.quorumMode === "fixed" && f.quorum !== base.quorum));
  const doSave = async () => {
    if (!f || !valid) {
      toast.error(
        !packOk
          ? tx("Choose from 0 to 30 days before the meeting.")
          : !mpiOk
            ? tx("Choose from 1 to 120 minutes per item.")
            : tx("A fixed quorum must be a whole number from 1 to 50."),
      );
      return false;
    }
    setBusy(true);
    try {
      if (prefsDirty) await savePrefs({ data: { packDays: pd, minutesPerItem: mpi } });
      const next = await save({
        data: {
          cadence: f.cadence,
          quorumMode: f.quorumMode,
          quorum: f.quorumMode === "fixed" ? q : 0,
          majorityRule: f.majorityRule,
        },
      });
      qc.setQueryData(committeeRulesQuery().queryKey, next);
      await qc.invalidateQueries({ queryKey: ["committee"] });
      toast.success(tx("Committee rules saved"));
      return true;
    } catch (e) {
      toast.error(tl(errText(e)));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const shellOwnsSave = useUnsavedForm("committee-rules", {
    label: tx("Committee rules"),
    dirty,
    busy,
    save: doSave,
    discard: () => base && setF(base),
  });
  if (!rules || !f)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {isError ? tx("Couldn't load the committee rules.") : tx("Loading…")}
      </p>
    );
  const draftWarning = quorumWarning(f.quorumMode, fixedOk ? q : 0, rules.voting);
  const required = quorumRequired(f.quorumMode, fixedOk ? q : 0, rules.voting);
  const body = (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void doSave();
      }}
    >
      <label className="block text-sm sm:max-w-xs">
        {tx("How often the committee meets")}
        <select
          className={field}
          value={f.cadence}
          onChange={(e) => setF({ ...f, cadence: e.target.value as Cadence })}
        >
          <option value="quarterly">{tx("Every quarter")}</option>
          <option value="semiannual">{tx("Every six months")}</option>
        </select>
      </label>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-foreground">{tx("Committee quorum")}</legend>
        <p className="text-xs text-muted-foreground">
          {tx(
            "Voting members (chair and members) who must be present to open a session and record decisions. Observers and the secretary don't count.",
          )}
        </p>
        <label
          className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${f.quorumMode === "auto" ? "border-primary bg-primary/5" : "border-border"}`}
        >
          <input
            type="radio"
            name="quorum-mode"
            className="mt-1 accent-primary"
            checked={f.quorumMode === "auto"}
            onChange={() => setF({ ...f, quorumMode: "auto" })}
          />
          <span>
            <span className="font-medium text-foreground">{tx("Automatic (recommended)")}</span>
            <span className="block text-xs text-muted-foreground">
              {tx(
                "A majority of active voting members: {required} of {voting} today. It adjusts when members join or leave.",
                { required: autoQuorum(rules.voting), voting: rules.voting },
              )}
            </span>
          </span>
        </label>
        <label
          className={`flex cursor-pointer flex-wrap items-start gap-2 rounded-lg border p-3 text-sm ${f.quorumMode === "fixed" ? "border-primary bg-primary/5" : "border-border"}`}
        >
          <input
            type="radio"
            name="quorum-mode"
            className="mt-1 accent-primary"
            checked={f.quorumMode === "fixed"}
            onChange={() => setF({ ...f, quorumMode: "fixed" })}
          />
          <span className="min-w-0 flex-1">
            <span className="font-medium text-foreground">{tx("Fixed number")}</span>
            <span className="block text-xs text-muted-foreground">
              {tx("Always the same number of voting members, from 1 to 50.")}
            </span>
          </span>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={FIXED_QUORUM_MAX}
            step={1}
            className="w-24"
            aria-label={tx("Fixed quorum")}
            aria-invalid={f.quorumMode === "fixed" && !fixedOk}
            disabled={f.quorumMode !== "fixed"}
            value={f.quorum}
            onChange={(e) => setF({ ...f, quorum: e.target.value })}
          />
        </label>
        {draftWarning ? (
          <p role="alert" className="flex items-start gap-2 text-sm text-foreground">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            {draftWarning === "no_voting_members"
              ? tx("There are no active voting members yet, so sessions can't be opened.")
              : tx(
                  "This quorum ({required}) is more than the {voting} active voting members. Sessions can't be opened until enough members are added.",
                  { required, voting: rules.voting },
                )}
          </p>
        ) : null}
      </fieldset>

      <label className="block text-sm sm:max-w-xs">
        {tx("Majority rule")}
        <select
          className={field}
          value={f.majorityRule}
          onChange={(e) => setF({ ...f, majorityRule: e.target.value as MajorityRule })}
        >
          {(Object.keys(MAJORITY_LABELS) as MajorityRule[]).map((k) => (
            <option key={k} value={k}>
              {tl(MAJORITY_LABELS[k].label)}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-muted-foreground">
          {tl(MAJORITY_LABELS[f.majorityRule].hint)}{" "}
          {tx(
            "Abstentions don't count. On a tie, the chair's vote decides; if the chair didn't vote for or against, the item does not pass.",
          )}
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">
          {tx("Send the pre-read pack (days before the meeting)")}
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            max={PACK_DAYS_MAX}
            step={1}
            className="mt-1 w-28"
            aria-invalid={!packOk}
            value={f.packDays}
            onChange={(e) => setF({ ...f, packDays: e.target.value })}
          />
          <span className="mt-1 block text-xs text-muted-foreground">
            {tx(
              "Linked members get an in-app notice this many days before a meeting in review (0 = no notice). Notices and email stay on hold until the owner releases live notifications.",
            )}
          </span>
        </label>
        <label className="block text-sm">
          {tx("Minutes per agenda item")}
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={MINUTES_PER_ITEM_MAX}
            step={1}
            className="mt-1 w-28"
            aria-invalid={!mpiOk}
            value={f.minutesPerItem}
            onChange={(e) => setF({ ...f, minutesPerItem: e.target.value })}
          />
          <span className="mt-1 block text-xs text-muted-foreground">
            {tx(
              "Default time for the item timer in live meeting mode and the length of calendar invites.",
            )}
          </span>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {tx(
          "Recording an outcome that differs from the vote result (approving without a passing vote, or rejecting a passing vote) needs an override reason, which is shown in the minutes and the decision register.",
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        {tx(
          "Separate from request decisions: one administrator decides each request, and requesters can't decide their own request.",
        )}
      </p>
      {!shellOwnsSave && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!dirty || busy}
            onClick={() => base && setF(base)}
          >
            {tx("Discard")}
          </Button>
          <Button type="submit" disabled={!dirty || busy || !valid}>
            {tx("Save rules")}
          </Button>
        </div>
      )}
    </form>
  );
  return inSettings ? (
    <div className="space-y-3">{body}</div>
  ) : (
    <Panel id="mb-settings" title={tx("Meeting rules")}>
      {body}
    </Panel>
  );
}

type SetupRole = "chair" | "member" | "secretary";
interface SetupRow {
  key: number;
  fullName: string;
  jobTitle: string;
  email: string;
}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const emailOk = (e: string) => !e.trim() || EMAIL.test(e.trim());
const rowOk = (r: SetupRow) => !!r.fullName.trim() && emailOk(r.email);
const filled = (r: SetupRow) => !!(r.fullName.trim() || r.jobTitle.trim() || r.email.trim());
let nextKey = 1;
const blank = (): SetupRow => ({ key: nextKey++, fullName: "", jobTitle: "", email: "" });

const STEPS = ["Chair", "Voting members", "Secretary", "Review"] as const;

/** First-time set-up: chair, voting members and an optional secretary, saved together. */
export function CommitteeSetupWizard() {
  const { tl, tx } = useI18n();
  const setup = useServerFn(setupCommittee);
  const { run, busy } = useCommitteeAction();
  const [step, setStep] = useState(0);
  const [chair, setChair] = useState<SetupRow>(blank);
  const [members, setMembers] = useState<SetupRow[]>(() => [blank(), blank()]);
  const [secretary, setSecretary] = useState<SetupRow>(blank);
  const usedMembers = members.filter(filled);
  const stepOk =
    step === 0
      ? rowOk(chair)
      : step === 1
        ? usedMembers.every(rowOk)
        : step === 2
          ? !filled(secretary) || rowOk(secretary)
          : true;
  const voting = 1 + usedMembers.length;
  const people: { role: SetupRole; row: SetupRow }[] = [
    { role: "chair", row: chair },
    ...usedMembers.map((row) => ({ role: "member" as const, row })),
    ...(filled(secretary) ? [{ role: "secretary" as const, row: secretary }] : []),
  ];
  const roleLabel: Record<SetupRole, string> = {
    chair: tx("Chair"),
    member: tx("Member"),
    secretary: tx("Secretary"),
  };
  const finish = () =>
    run(
      () =>
        setup({
          data: {
            members: people.map(({ role, row }) => ({
              role,
              fullName: row.fullName.trim(),
              jobTitle: row.jobTitle.trim(),
              email: row.email.trim(),
            })),
          },
        }),
      "Committee set up",
    );
  const rowFields = (r: SetupRow, set: (r: SetupRow) => void, label: string) => (
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="text-sm">
        {tx("Full name")}
        <Input
          className="mt-1"
          maxLength={120}
          value={r.fullName}
          aria-label={`${label} — ${tx("Full name")}`}
          onChange={(e) => set({ ...r, fullName: e.target.value })}
        />
      </label>
      <label className="text-sm">
        {tx("Job title")}
        <Input
          className="mt-1"
          maxLength={120}
          value={r.jobTitle}
          aria-label={`${label} — ${tx("Job title")}`}
          onChange={(e) => set({ ...r, jobTitle: e.target.value })}
        />
      </label>
      <label className="text-sm">
        {tx("Email (optional)")}
        <Input
          className="mt-1"
          type="email"
          dir="ltr"
          maxLength={254}
          value={r.email}
          aria-label={`${label} — ${tx("Email (optional)")}`}
          aria-invalid={!emailOk(r.email)}
          onChange={(e) => set({ ...r, email: e.target.value })}
        />
      </label>
    </div>
  );
  return (
    <section
      aria-labelledby="cm-setup"
      className="space-y-4 rounded-xl border border-primary/40 bg-primary/5 p-4"
    >
      <div>
        <h2 id="cm-setup" className="font-display text-base font-semibold text-foreground">
          {tx("Set up the committee")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {tx(
            "Add the chair, the voting members and a secretary. Sessions can be opened once enough voting members exist to reach the quorum.",
          )}
        </p>
      </div>
      <ol className="flex flex-wrap gap-2 text-xs" aria-label={tx("Set-up steps")}>
        {STEPS.map((s, i) => (
          <li
            key={s}
            aria-current={i === step ? "step" : undefined}
            className={`rounded-full border px-2.5 py-1 ${i === step ? "border-primary bg-primary/10 font-medium text-foreground" : "border-border text-muted-foreground"}`}
          >
            {i + 1}. {tl(s)}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-2">
          <p className="text-sm text-foreground">
            {tx("The chair leads sessions, votes and decides ties.")}
          </p>
          {rowFields(chair, setChair, tx("Chair"))}
        </div>
      )}
      {step === 1 && (
        <div className="space-y-3">
          <p className="text-sm text-foreground">
            {tx("Members vote on agenda items. Leave unused rows empty.")}
          </p>
          {members.map((m, i) => (
            <div key={m.key} className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                {rowFields(
                  m,
                  (r) => setMembers(members.map((x) => (x.key === m.key ? r : x))),
                  tx("Member {n}", { n: i + 1 }),
                )}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 shrink-0"
                aria-label={tx("Remove member {n}", { n: i + 1 })}
                onClick={() => setMembers(members.filter((x) => x.key !== m.key))}
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={members.length >= 25}
            onClick={() => setMembers([...members, blank()])}
          >
            <Plus aria-hidden="true" /> {tx("Add another member")}
          </Button>
        </div>
      )}
      {step === 2 && (
        <div className="space-y-2">
          <p className="text-sm text-foreground">
            {tx(
              "Optional. The secretary prepares agendas and records attendance, votes and minutes, but does not vote.",
            )}
          </p>
          {rowFields(secretary, setSecretary, tx("Secretary"))}
        </div>
      )}
      {step === 3 && (
        <div className="space-y-2">
          <ul className="divide-y divide-border rounded-lg border border-border bg-background">
            {people.map(({ role, row }) => (
              <li key={row.key} className="flex flex-wrap items-center gap-2 p-2 text-sm">
                <span className="min-w-0 flex-1 font-medium text-foreground">
                  {row.fullName}
                  {row.jobTitle && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {row.jobTitle}
                    </span>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">{roleLabel[role]}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-foreground">
            {tx(
              "{voting} voting members. With automatic quorum, {required} must be present to open a session.",
              { voting, required: autoQuorum(voting) },
            )}
          </p>
        </div>
      )}

      <div className="flex flex-wrap justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={step === 0 || busy}
          onClick={() => setStep(step - 1)}
        >
          <ArrowLeft aria-hidden="true" className="" /> {tx("Back")}
        </Button>
        {step < 3 ? (
          <Button type="button" disabled={!stepOk} onClick={() => setStep(step + 1)}>
            {tx("Next")} <ArrowRight aria-hidden="true" className="" />
          </Button>
        ) : (
          <Button type="button" disabled={busy} onClick={() => void finish()}>
            {tx("Save committee")}
          </Button>
        )}
      </div>
    </section>
  );
}

/** Admin only: removes the sample members (deactivates any used in decisions or finalized minutes). */
export function RemoveSampleMembers({ count }: { count: number }) {
  const { tx } = useI18n();
  const { isAdmin } = useAuth();
  const remove = useServerFn(removeSampleMembers);
  const { run, busy } = useCommitteeAction();
  const { confirm, confirmationDialog } = useConfirmDialog();
  if (!isAdmin || count === 0) return null;
  return (
    <>
      {confirmationDialog}
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          if (
            !(await confirm(
              tx(
                "Remove the {count} sample members? Members never used in a decision or finalized minutes are deleted; the rest are deactivated so the records stay intact.",
                { count },
              ),
              { title: tx("Remove sample members?"), confirmLabel: tx("Remove sample members") },
            ))
          )
            return;
          const r = await run(() => remove());
          if (r)
            toast.success(
              tx("Sample members removed: {deleted} deleted, {deactivated} deactivated.", r),
            );
        }}
      >
        <UserMinus aria-hidden="true" /> {tx("Remove sample members")}
      </Button>
    </>
  );
}
