import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import {
  aiCyberBrief,
  aiExitPlan,
  aiOwnerReview,
  aiTextFixes,
  aiTriageRequest,
} from "@/lib/ai-work.functions";
import {
  sunsetDate,
  type CheckedFix,
  type CyberBrief,
  type ExitPlanDraft,
  type OwnerReview,
  type RequestTriage,
  type TriageRoute,
} from "@/lib/ai-work";
import { FeatureGate } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { AiCard, BulletList } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

const copy = (text: string, done: string, tx: (s: string) => string) =>
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.success(done))
    .catch(() => toast.error(tx("Could not copy. Select the text instead.")));

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[9rem_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const OUTCOME: Record<CyberBrief["outcome"], { label: string; tone: string }> = {
  looks_clear: { label: "Nothing major missing", tone: "bg-primary/10 text-primary-ink" },
  need_info: { label: "Needs more information", tone: "bg-warning/15 text-foreground" },
  concern: { label: "Possible concern", tone: "bg-destructive/10 text-destructive" },
};

/**
 * Cybersecurity approvers: a security brief for an Adopt request or a yearly re-check.
 * "Use as starting note" only fills the note box; the approver still checks and decides.
 */
export function CyberBriefCard({
  target,
  onUseNote,
}: {
  target: { itemId: string } | { techRequestId: string };
  onUseNote: (note: string) => void;
}) {
  const { tx, tl } = useI18n();
  const tool = useAiTool<{ target: typeof target }, CyberBrief>(useServerFn(aiCyberBrief) as never);
  const v = tool.value;
  return (
    <FeatureGate feature="ai_insights">
      <AiCard
        compact
        title={tx("Security brief")}
        description={tx(
          "Summarises what the request says about data, integrations and access, and what you still need to verify.",
        )}
        action={tx("Prepare brief")}
        busy={tool.busy}
        error={tool.error}
        onRun={() => void tool.run({ target })}
      >
        {v && (
          <>
            <p className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${OUTCOME[v.outcome].tone}`}
              >
                {tl(OUTCOME[v.outcome].label)}
              </span>
            </p>
            <p>{v.summary}</p>
            <Facts
              rows={[
                [tx("Data it handles"), v.dataHandled],
                [tx("Connects to"), v.integrations],
                [tx("Sign-in and access"), v.access],
              ]}
            />
            {v.gaps.length > 0 && (
              <div>
                <p className="font-medium">{tx("Ask the requester")}</p>
                <BulletList items={v.gaps} />
              </div>
            )}
            {v.checks.length > 0 && (
              <div>
                <p className="font-medium">{tx("Verify before you decide")}</p>
                <BulletList items={v.checks} />
              </div>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onUseNote(v.note);
                toast.success(tx("Note filled in. Complete it with what you checked."));
              }}
            >
              {tx("Use as starting note")}
            </Button>
          </>
        )}
      </AiCard>
    </FeatureGate>
  );
}

/** Owner (or editor): prepares the periodic review; can drop its summary into the change reason. */
export function OwnerReviewCard({
  itemId,
  onUseReason,
}: {
  itemId: string;
  onUseReason?: ((text: string) => void) | undefined;
}) {
  const { tx, tl } = useI18n();
  const tool = useAiTool<{ itemId: string }, OwnerReview>(useServerFn(aiOwnerReview) as never);
  const v = tool.value;
  const text = v
    ? [
        v.summary,
        v.changes.length ? `Changes: ${v.changes.join("; ")}` : "",
        `Ring: ${v.ringFits ? "still fits" : `consider ${v.ring}`} — ${v.ringNote}`,
      ]
        .filter(Boolean)
        .join("\n")
    : "";
  return (
    <FeatureGate feature="ai_insights">
      <AiCard
        compact
        title={tx("Prepare my review")}
        description={tx(
          "What changed since the last review, whether the ring still fits, and what to confirm.",
        )}
        action={tx("Prepare")}
        busy={tool.busy}
        error={tool.error}
        onRun={() => void tool.run({ itemId })}
      >
        {v && (
          <>
            <p>{v.summary}</p>
            <div>
              <p className="font-medium">{tx("Since the last review")}</p>
              <BulletList items={v.changes} empty={tx("No recorded changes.")} />
            </div>
            <p>
              <span className="font-medium">{tx("Ring:")}</span>{" "}
              {v.ringFits
                ? tx("still fits")
                : tx("consider {ring}", {
                    ring: tl(v.ring.charAt(0).toUpperCase() + v.ring.slice(1)),
                  })}{" "}
              — {v.ringNote}
            </p>
            {v.questions.length > 0 && (
              <div>
                <p className="font-medium">{tx("Confirm before you save")}</p>
                <BulletList items={v.questions} />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {onUseReason && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onUseReason(text.slice(0, 500))}
                >
                  {tx("Use as reason")}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => copy(text, tx("Review copied."), tx)}
              >
                <Copy className="size-4" aria-hidden="true" /> {tx("Copy text")}
              </Button>
            </div>
          </>
        )}
      </AiCard>
    </FeatureGate>
  );
}

export interface ExitPlanFields {
  plan_kind: "deprecation";
  replacement_id: string;
  migration_milestone: string;
  sunset_date: string;
}

/** Editors and owners: drafts an exit plan and can fill the plan fields of the open form. */
export function ExitPlanCard({
  itemId,
  onApply,
}: {
  itemId: string;
  onApply: (f: ExitPlanFields) => void;
}) {
  const { tx } = useI18n();
  const { items } = useRadarStore();
  const tool = useAiTool<{ itemId: string }, ExitPlanDraft>(useServerFn(aiExitPlan) as never);
  const v = tool.value;
  const replacement = v
    ? items.find(
        (i) =>
          i.id !== itemId && i.name.trim().toLowerCase() === v.replacement.trim().toLowerCase(),
      )
    : undefined;
  return (
    <FeatureGate feature="ai_insights">
      <AiCard
        compact
        title={tx("Draft an exit plan")}
        description={tx("Replacement, phases, retirement date and risks for moving teams off.")}
        action={tx("Draft plan")}
        busy={tool.busy}
        error={tool.error}
        onRun={() => void tool.run({ itemId })}
      >
        {v && (
          <>
            <Facts
              rows={[
                [
                  tx("Replacement"),
                  replacement
                    ? `${replacement.name} — ${v.why}`
                    : tx("None suggested from the radar"),
                ],
                [tx("Next milestone"), v.milestone],
                [tx("Retire by"), sunsetDate(v.sunsetMonths, new Date())],
              ]}
            />
            {v.phases.map((p) => (
              <div key={p.name}>
                <p className="font-medium">{p.name}</p>
                <BulletList items={p.steps} />
              </div>
            ))}
            {v.risks.length > 0 && (
              <div>
                <p className="font-medium">{tx("Risks")}</p>
                <BulletList items={v.risks} />
              </div>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onApply({
                  plan_kind: "deprecation",
                  replacement_id: replacement?.id ?? "",
                  migration_milestone: v.milestone.slice(0, 500),
                  sunset_date: sunsetDate(v.sunsetMonths, new Date()),
                });
                toast.success(tx("Plan fields filled in. Review them, then Save."));
              }}
            >
              {tx("Fill in the plan fields")}
            </Button>
          </>
        )}
      </AiCard>
    </FeatureGate>
  );
}

const ROUTE: Record<TriageRoute, string> = {
  section_editors: "Section editors",
  cybersecurity: "Cybersecurity",
  committee: "Governance committee",
  architecture: "Architecture",
  admin_only: "Admin can decide alone",
};
const PRIORITY: Record<RequestTriage["priority"], string> = {
  high: "bg-destructive/10 text-destructive",
  normal: "bg-muted text-foreground",
  low: "bg-muted text-muted-foreground",
};

/** Admins: who should look at a new request, whether it needs the committee, and overlaps. */
export function RequestTriageCard({ id }: { id: string }) {
  const { tx, tl } = useI18n();
  const tool = useAiTool<{ id: string }, RequestTriage>(useServerFn(aiTriageRequest) as never);
  const v = tool.value;
  return (
    <FeatureGate feature="ai_classify">
      <AiCard
        title={tx("Triage this request")}
        description={tx(
          "Suggests priority, who should review it, whether it needs the committee, and overlaps with what is already on the radar.",
        )}
        action={tx("Triage")}
        busy={tool.busy}
        error={tool.error}
        onRun={() => void tool.run({ id })}
      >
        {v && (
          <>
            <p className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${PRIORITY[v.priority]}`}
              >
                {v.priority === "high"
                  ? tx("High priority")
                  : v.priority === "low"
                    ? tx("Low priority")
                    : tx("Normal priority")}
              </span>
              {v.needsCommittee && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary-ink">
                  {tx("Needs the committee")}
                </span>
              )}
            </p>
            <p>{v.reason}</p>
            <Facts
              rows={[
                [tx("Review by"), v.routes.map((r) => tl(ROUTE[r])).join(", ") || "—"],
                [tx("Overlaps with"), v.duplicates.join(", ") || tx("None found")],
              ]}
            />
            {v.missing.length > 0 && (
              <div>
                <p className="font-medium">{tx("Ask the requester for")}</p>
                <BulletList items={v.missing} />
              </div>
            )}
          </>
        )}
      </AiCard>
    </FeatureGate>
  );
}

const FIELD_LABEL: Record<CheckedFix["field"], string> = {
  description: "Description",
  rationale: "Rationale",
  whenToUse: "When to use",
  whenNotToUse: "When not to use",
  relationNote: "Relationship note",
};

/** Editors: weak or placeholder texts with a suggested rewrite; each one is applied separately. */
export function TextFixesCard() {
  const { tx, tl } = useI18n();
  const { items, upsert } = useRadarStore();
  const qc = useQueryClient();
  const tool = useAiTool<object, { fixes: CheckedFix[] }>(useServerFn(aiTextFixes) as never);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [done, setDone] = useState<Record<number, "saved" | "skipped">>({});
  const [busy, setBusy] = useState<number | null>(null);
  const fixes = tool.value?.fixes ?? [];

  const apply = async (n: number, f: CheckedFix) => {
    const text = (edits[n] ?? f.suggested).trim();
    if (!text) return;
    setBusy(n);
    try {
      if (f.field === "relationNote") {
        const { data: row, error } = await supabase
          .from("technology_stewardship")
          .select("*")
          .eq("item_id", f.itemId)
          .maybeSingle();
        if (error || !row) throw new Error(tx("Could not load the relationships."));
        const rels = (Array.isArray(row.relations) ? row.relations : []) as {
          target: string;
          type: string;
          note: string;
        }[];
        const next = rels.map((r) =>
          r.target === f.relatedId && r.note.trim() === f.current.trim()
            ? { ...r, note: text.slice(0, 280) }
            : r,
        );
        const { error: e2 } = await supabase.rpc("stewardship_upsert", {
          _item: f.itemId,
          _p: { ...row, relations: next },
          _expected_revision: row.revision,
          _reason: "Relationship note rewritten with AI and reviewed by an editor",
        });
        if (e2) throw e2;
        await qc.invalidateQueries({ queryKey: ["stewardship"] });
      } else {
        const item = items.find((i) => i.id === f.itemId);
        if (!item) throw new Error(tx("Technology not found."));
        const ok = await upsert(
          { ...item, [f.field]: text },
          { reason: "Text rewritten with AI and reviewed by an editor", source: "detail" },
        );
        if (!ok) return;
      }
      setDone((d) => ({ ...d, [n]: "saved" }));
      toast.success(tx("Saved to {name}.", { name: f.technology }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Could not save."));
    } finally {
      setBusy(null);
    }
  };

  return (
    <AiCard
      title={tx("Clean up weak texts")}
      description={tx(
        "Finds placeholder, test or unclear texts in descriptions, guidance and relationship notes, and suggests a rewrite you can edit and apply one by one.",
      )}
      action={tx("Find texts")}
      busy={tool.busy}
      error={tool.error}
      onRun={() => {
        setEdits({});
        setDone({});
        void tool.run({});
      }}
    >
      {tool.value &&
        (fixes.length === 0 ? (
          <p className="text-muted-foreground">{tx("No weak texts found.")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {fixes.map((f, n) => (
              <li key={`${f.itemId}-${f.field}-${f.relatedId ?? ""}`} className="space-y-2 p-3">
                <p className="font-medium">
                  {f.technology} · {tl(FIELD_LABEL[f.field])}
                  {f.field === "relationNote" && f.relatedTo ? ` → ${f.relatedTo}` : ""}
                  <span className="font-normal text-muted-foreground"> — {f.reason}</span>
                </p>
                <p className="text-muted-foreground">
                  <span className="font-medium text-foreground">{tx("Now:")}</span>{" "}
                  <span className="[overflow-wrap:anywhere]">{f.current || tx("(empty)")}</span>
                </p>
                {done[n] ? (
                  <p className="text-sm text-muted-foreground">
                    {done[n] === "saved" ? tx("Saved.") : tx("Skipped.")}
                  </p>
                ) : (
                  <>
                    <label className="block">
                      <span className="sr-only">{tx("Suggested text")}</span>
                      <textarea
                        className="min-h-14 w-full rounded-lg border border-input bg-background p-2 text-sm"
                        maxLength={f.field === "relationNote" ? 280 : 4000}
                        value={edits[n] ?? f.suggested}
                        onChange={(e) => setEdits((p) => ({ ...p, [n]: e.target.value }))}
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => void apply(n, f)}
                      >
                        {busy === n ? tx("Saving…") : tx("Apply")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => setDone((d) => ({ ...d, [n]: "skipped" }))}
                      >
                        {tx("Skip")}
                      </Button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        ))}
    </AiCard>
  );
}
