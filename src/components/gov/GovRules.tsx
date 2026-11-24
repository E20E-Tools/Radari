import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getGovMetrics } from "@/lib/gov.functions";
import { MAJORITY_LABEL, quarterOf, quarterRange, type GovSettings } from "@/lib/gov";
import { govBoardQuery, useGovMutate } from "./query";
import { Field } from "./ui";
import { fieldClass } from "./ui-helpers";

/** Committee rules (admins): quorum, majority, deadlines and the readiness checklist for items. */
export function GovRulesForm() {
  const board = useQuery(govBoardQuery());
  const s = board.data?.settings;
  const admin = board.data?.access.admin ?? false;
  const { run, busy } = useGovMutate();
  const [form, setForm] = useState<GovSettings | null>(null);
  useEffect(() => {
    if (s)
      setForm({ ...s, requirements: s.requirements.map((r) => ({ key: r.key, label: r.label })) });
  }, [s]);
  if (board.isPending)
    return <p className="text-sm text-muted-foreground">Loading committee rules…</p>;
  if (!form)
    return (
      <p className="text-sm text-muted-foreground">The committee rules are not available to you.</p>
    );
  const set = <K extends keyof GovSettings>(k: K, v: GovSettings[K]) =>
    setForm({ ...form, [k]: v });
  const reqs = form.requirements;
  const save = () =>
    run(
      {
        op: "settings_save",
        p: {
          quorum_mode: form.quorum_mode,
          quorum_fixed: form.quorum_mode === "fixed" ? form.quorum_fixed : 0,
          majority_rule: form.majority_rule,
          decision_sla_days: form.decision_sla_days,
          circulation_days: form.circulation_days,
          requirements: reqs
            .filter((r) => r.label.trim().length >= 2)
            .map((r, i) => ({ key: r.key || `req_${i + 1}`, label: r.label.trim() })),
        },
      },
      "Committee rules saved",
    );
  return (
    <fieldset disabled={!admin || busy} className="space-y-4">
      {!admin && (
        <p className="text-sm text-muted-foreground">Only administrators can change the rules.</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Quorum"
          hint="Automatic = more than half of the voting members not recused from the item."
        >
          <select
            className={fieldClass}
            value={form.quorum_mode}
            onChange={(e) => set("quorum_mode", e.target.value as GovSettings["quorum_mode"])}
          >
            <option value="auto">Automatic (majority of voters)</option>
            <option value="fixed">A fixed number of voters</option>
          </select>
        </Field>
        {form.quorum_mode === "fixed" && (
          <Field label="Fixed quorum" hint="Capped at the number of eligible voters.">
            <input
              type="number"
              min={1}
              max={100}
              className={fieldClass}
              value={form.quorum_fixed || 1}
              onChange={(e) => set("quorum_fixed", Math.max(1, Number(e.target.value) || 1))}
            />
          </Field>
        )}
        <Field label="Majority rule" hint="Abstentions are not counted.">
          <select
            className={fieldClass}
            value={form.majority_rule}
            onChange={(e) => set("majority_rule", e.target.value as GovSettings["majority_rule"])}
          >
            {Object.entries(MAJORITY_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Decision deadline (days)"
          hint="Each new item is due this many days after it is submitted."
        >
          <input
            type="number"
            min={1}
            max={365}
            className={fieldClass}
            value={form.decision_sla_days}
            onChange={(e) =>
              set("decision_sla_days", Math.min(365, Math.max(1, Number(e.target.value) || 1)))
            }
          />
        </Field>
        <Field
          label="Circulation voting window (days)"
          hint="Default time members get to vote remotely."
        >
          <input
            type="number"
            min={1}
            max={60}
            className={fieldClass}
            value={form.circulation_days}
            onChange={(e) =>
              set("circulation_days", Math.min(60, Math.max(1, Number(e.target.value) || 1)))
            }
          />
        </Field>
      </div>
      <div>
        <p className="text-sm font-medium">
          Requirements before an item can be scheduled or circulated
        </p>
        <p className="text-xs text-muted-foreground">
          New items copy this checklist; existing items keep theirs.
        </p>
        <ul className="mt-2 space-y-2">
          {reqs.map((r, i) => (
            <li key={i} className="flex gap-2">
              <input
                aria-label={`Requirement ${i + 1}`}
                className={`${fieldClass} mt-0`}
                value={r.label}
                maxLength={120}
                onChange={(e) =>
                  set(
                    "requirements",
                    reqs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                  )
                }
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove requirement ${i + 1}`}
                onClick={() =>
                  set(
                    "requirements",
                    reqs.filter((_, j) => j !== i),
                  )
                }
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        {reqs.length < 12 && (
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() =>
              set("requirements", [...reqs, { key: `req_${Date.now() % 100000}`, label: "" }])
            }
          >
            <Plus className="size-4" aria-hidden="true" /> Add requirement
          </Button>
        )}
      </div>
      {admin && (
        <Button onClick={() => void save()} disabled={busy}>
          {busy ? "Saving…" : "Save rules"}
        </Button>
      )}
    </fieldset>
  );
}

/** Settings overview card: what the committee has waiting or overdue this quarter. */
export function GovAttentionKpi() {
  const load = useServerFn(getGovMetrics);
  const period = quarterOf();
  const q = useQuery({
    queryKey: ["gov-metrics", period],
    queryFn: () => load({ data: quarterRange(period) }),
    retry: false,
  });
  if (!q.data) return null;
  const m = q.data;
  const parts = [
    `${m.waiting} waiting for a decision`,
    `${m.past_due} past the deadline`,
    `${m.actions_overdue} overdue actions`,
    `${m.reviews_due} impact reviews due`,
  ];
  return (
    <section
      aria-label="Governance committee"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h2 className="font-semibold">Governance committee</h2>
      <p className="mt-1 text-sm text-muted-foreground">{parts.join(" · ")}</p>
      <Link to="/manage/committee" className="mt-2 inline-block text-sm underline">
        Open the committee
      </Link>
    </section>
  );
}
