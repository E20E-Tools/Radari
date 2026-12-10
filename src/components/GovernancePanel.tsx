import { useConfirmDialog } from "@/components/ConfirmDialog";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, FileUp, MessageSquare, RotateCcw, Send, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { SettingRow, SettingsActions, SettingsCard } from "@/components/manage/settings-ui";
import { settingsChanges, useUnsavedForm } from "@/components/manage/unsaved-context";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import {
  actOnRequest,
  getGovernance,
  listReviewers,
  saveGovernancePolicy,
  getGitSyncStatus,
  setGitSyncMode,
} from "@/lib/governance.functions";
import {
  REVIEW_STAGES,
  canAct,
  stageLabels,
  attachmentPath,
  attachmentContentType,
  validateAttachment,
  ATTACHMENT_ACCEPT,
  ATTACHMENT_ERROR,
  DEFAULT_POLICY,
  type GovAction,
  type GovernancePolicy,
  type Stage,
} from "@/lib/governance";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { formatDateTime } from "@/lib/format-date";

const actionLabels: Record<string, [string, string]> = {
  comment: ["Comment", "Comment"],
  assign: ["Assigned reviewer", "Assigned reviewer"],
  set_financial: ["Financial review setting", "Financial review setting"],
  advance: ["Stage completed", "Stage completed"],
  approve: ["Admin approval", "Admin approval"],
  needs_info: ["More information requested", "More information requested"],
  reject: ["Rejected", "Rejected"],
  publish: ["Published to radar", "Published to radar"],
  reopen: ["Reopened", "Reopened"],
  attach: ["Attachment", "Attachment"],
  reply: ["Requester reply", "Requester reply"],
};
const denyLabels: Record<"self_review" | "already_voted" | "not_assigned", [string, string]> = {
  self_review: ["You cannot review your own request.", "You cannot review your own request."],
  already_voted: ["You already approved this request.", "You already approved this request."],
  not_assigned: [
    "Only the assigned reviewer or an admin can act at this stage.",
    "Only the assigned reviewer or an admin can act at this stage.",
  ],
};

function useGovernance() {
  const fn = useServerFn(getGovernance);
  return useQuery({ queryKey: ["governance"], queryFn: () => fn(), refetchInterval: 15000 });
}

export function GovernancePanel({ request: r }: { request: TechnologyRequest }) {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const L = (x: [string, string]) => x[0];
  const { user, isAdmin, canEdit } = useAuth();
  const qc = useQueryClient();
  const act = useServerFn(actOnRequest);
  const reviewersFn = useServerFn(listReviewers);
  const { data: gov } = useGovernance();
  const reviewers = useQuery({
    queryKey: ["governance-reviewers"],
    queryFn: () => reviewersFn(),
    enabled: isAdmin,
  });
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const policy = gov?.policy ?? DEFAULT_POLICY;
  const decisions = (gov?.decisions ?? []).filter((d) => d.request_id === r.id);
  const assignments = (gov?.assignments ?? []).filter((a) => a.request_id === r.id);
  const current = assignments.find((a) => a.stage === r.stage);
  const votes = decisions
    .filter((d) => d.action === "approve" && d.stage === "committee" && d.round === r.round)
    .map((d) => d.actor_id);
  const who = { userId: user?.id ?? "", isAdmin, isMember: canEdit };
  const state = {
    user_id: r.user_id,
    status: r.status,
    stage: r.stage,
    published_at: r.published_at,
    assignee: current?.reviewer_id ?? null,
    votedBy: votes,
  };
  const emailOf = (id: string) =>
    reviewers.data?.find((x) => x.user_id === id)?.email ??
    (id === user?.id ? "You" : id.slice(0, 8));

  const run = async (action: GovAction, extra: { assignee?: string; financial?: boolean } = {}) => {
    if (
      action === "publish" &&
      !(await confirm(
        "Apply this approved request to the radar now? It updates the technology as requested and records your decision reason. Visitor visibility follows the current publication policy. Cancel keeps the request and radar unchanged.",
      ))
    )
      return;
    setBusy(true);
    setError("");
    try {
      await act({
        data: {
          id: r.id,
          action,
          reason,
          expectedRevision: r.revision,
          assignee: extra.assignee ?? null,
          financial: extra.financial ?? null,
        },
      });
      setReason("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["technology-requests"] }),
        qc.invalidateQueries({ queryKey: ["governance"] }),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusy(false);
    }
  };
  const allowed = (a: GovAction) => canAct(a, state, who, policy) === null;
  const btn = (
    a: GovAction,
    label: [string, string],
    Icon: typeof Check,
    variant: "default" | "outline" | "destructive" = "outline",
    needsReason = true,
  ) =>
    allowed(a) && (
      <Button
        key={a}
        size="sm"
        variant={variant}
        disabled={busy || (needsReason && !reason.trim())}
        onClick={() => run(a)}
      >
        <Icon className="size-4" />
        {L(label)}
      </Button>
    );

  const upload = async (file: File) => {
    const bad = validateAttachment(file);
    if (bad) {
      setError(bad === "size" ? "Maximum 10 MB" : ATTACHMENT_ERROR);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const path = attachmentPath(r.id, file.name, crypto.randomUUID());
      const { error: e } = await supabase.storage
        .from("request-attachments")
        .upload(path, file, { contentType: attachmentContentType(file.name), upsert: false });
      if (e) throw e;
      await act({
        data: {
          id: r.id,
          action: "attach",
          reason: file.name.slice(0, 200),
          expectedRevision: null,
          assignee: null,
          financial: null,
        },
      }).catch(() => {
        setError(
          "The file was uploaded, but it could not be recorded in the request history. Please try again or tell an admin.",
        );
      });
      await qc.invalidateQueries({ queryKey: ["governance"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  };
  const files = useQuery({
    queryKey: ["governance", "files", r.id],
    queryFn: async () =>
      (await supabase.storage.from("request-attachments").list(r.id, { limit: 100 })).data ?? [],
  });
  const open = async (name: string) => {
    const { data } = await supabase.storage
      .from("request-attachments")
      // Always download (Content-Disposition: attachment) so files never render on our origin.
      .createSignedUrl(`${r.id}/${name}`, 120, { download: name });
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };
  const selfBlocked =
    canAct("advance", { ...state, status: "pending", stage: "triage" }, who, policy) ===
    "self_review";

  return (
    <section className="space-y-4 border-t border-border pt-4" aria-label={"Governance workflow"}>
      {confirmationDialog}
      {selfBlocked && <p className="text-sm text-muted-foreground">{L(denyLabels.self_review)}</p>}

      <label className="block text-sm">
        {"Reason / reviewer note (required for every decision)"}
        <Textarea
          value={reason}
          maxLength={5000}
          onChange={(e) => setReason(e.target.value)}
          className="mt-1 min-h-20"
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {btn("approve", ["Approve", "Approve"], Check, "default")}
        {btn("needs_info", ["Request information", "Request information"], MessageSquare)}
        {btn("reject", ["Reject", "Reject"], X, "destructive")}
        {btn("publish", ["Publish to radar", "Publish to radar"], Upload, "default")}
        {btn("reopen", ["Reopen", "Reopen"], RotateCcw)}
        {btn("comment", ["Add comment", "Add comment"], Send)}
      </div>

      <div className="text-sm">
        <p className="text-xs text-muted-foreground">
          {"Attachments (private, up to 10 MB: PDF, images, Word, Excel, text)"}
        </p>
        <ul className="mt-1 space-y-1">
          {(files.data ?? []).map((f) => (
            <li key={f.name}>
              <button
                type="button"
                className="break-all text-primary underline-offset-2 hover:underline"
                onClick={() => open(f.name)}
              >
                {f.name.replace(/^[0-9a-f-]{36}-/, "")}
              </button>
            </li>
          ))}
        </ul>
        <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-primary">
          <FileUp className="size-4" />
          {"Attach file"}
          <input
            type="file"
            accept={ATTACHMENT_ACCEPT}
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void upload(f);
            }}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {decisions.length > 0 && (
        <div>
          <h3 className="text-sm font-medium">{"Decision record (immutable)"}</h3>
          <ol className="mt-2 space-y-2 border-s border-border ps-4">
            {decisions.map((d) => (
              <li key={d.id} className="text-sm">
                <p className="text-xs text-muted-foreground">
                  {L(actionLabels[d.action] ?? [d.action, d.action])} ·{" "}
                  {L(stageLabels[d.stage as Stage] ?? [d.stage, d.stage])} · {"round"} {d.round} ·{" "}
                  {emailOf(d.actor_id)} · {formatDateTime(d.created_at)}
                </p>
                {d.reason && <p className="whitespace-pre-wrap break-words">{d.reason}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

export function GovernancePolicyEditor() {
  const { tx } = useI18n();
  const { data: gov } = useGovernance();
  const qc = useQueryClient();
  const save = useServerFn(saveGovernancePolicy);
  const [draft, setDraft] = useState<GovernancePolicy | null>(null);
  const [busy, setBusy] = useState(false);
  const base = gov?.policy ?? DEFAULT_POLICY;
  const p = draft ?? base;
  const set = (patch: Partial<GovernancePolicy>) => setDraft({ ...p, ...patch });
  const changes = [
    ...settingsChanges(
      base,
      p,
      {
        quorum: "Required approvals",
        allow_self_approval: "Allow self approval",
        allow_reopen: "Allow reopening",
        financial_default: "Require financial review by default",
      },
      (key) => set({ [key]: base[key] }),
    ),
    ...settingsChanges(
      base.sla_days,
      p.sla_days,
      {
        triage: "Triage review time",
        architecture: "Architecture review time",
        security: "Security review time",
        financial: "Financial review time",
        committee: "Committee review time",
      },
      (key) => set({ sla_days: { ...p.sla_days, [key]: base.sla_days[key] } }),
    ),
  ];
  const doSave = async () => {
    if (!draft) return true;
    setBusy(true);
    try {
      await save({ data: draft });
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ["governance"] });
      toast.success(tx("Governance policy saved."));
      return true;
    } catch {
      toast.error(tx("Couldn't save the governance policy."));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const shellOwnsSave = useUnsavedForm("governance-policy", {
    label: tx("Governance policy"),
    dirty: changes.length > 0,
    busy,
    save: doSave,
    discard: () => setDraft(null),
    changes,
  });
  const num = "w-24 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
  const toggle = (
    k: "allow_self_approval" | "allow_reopen" | "financial_default",
    label: string,
  ) => (
    <SettingRow label={label} htmlFor={`gov-${k}`}>
      <Switch id={`gov-${k}`} checked={p[k]} onCheckedChange={(v) => set({ [k]: v })} />
    </SettingRow>
  );
  return (
    <div className="space-y-4">
      <SettingsCard
        id="governance-policy"
        title={tx("Governance policy")}
        description={tx("Quorum, review time per stage and request permissions.")}
      >
        <SettingRow
          label={tx("Required approvals (quorum)")}
          hint={tx("Not used while committee review is retired.")}
          htmlFor="gov-quorum"
        >
          <input
            id="gov-quorum"
            type="number"
            min={1}
            max={9}
            className={num}
            value={p.quorum}
            onChange={(e) => set({ quorum: Number(e.target.value) })}
          />
        </SettingRow>
        {REVIEW_STAGES.map((s) => (
          <SettingRow key={s} label={stageLabels[s][0]} htmlFor={`gov-sla-${s}`}>
            <span className="flex items-center gap-2">
              <input
                id={`gov-sla-${s}`}
                type="number"
                min={1}
                max={90}
                className={num}
                value={p.sla_days[s]}
                onChange={(e) => set({ sla_days: { ...p.sla_days, [s]: Number(e.target.value) } })}
              />
              <span className="text-sm text-muted-foreground">{tx("days")}</span>
            </span>
          </SettingRow>
        ))}
        {toggle("allow_self_approval", tx("Allow requesters to review their own request"))}
        {toggle("allow_reopen", tx("Allow reopening rejected requests"))}
        {toggle("financial_default", tx("Financial review by default for new requests"))}
        {!shellOwnsSave && (
          <SettingsActions>
            <Button variant="outline" disabled={!draft || busy} onClick={() => setDraft(null)}>
              {tx("Discard")}
            </Button>
            <Button disabled={!draft || busy} onClick={() => void doSave()}>
              {tx("Save policy")}
            </Button>
          </SettingsActions>
        )}
      </SettingsCard>
    </div>
  );
}

/** Git sync mode; lives in Settings → Integrations → API & Git sync. */
export function GitSyncModeSetting() {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const getStatus = useServerFn(getGitSyncStatus);
  const setMode = useServerFn(setGitSyncMode);
  const { data } = useQuery({ queryKey: ["governance", "git-sync"], queryFn: () => getStatus() });
  if (!data) return null;
  return (
    <SettingsCard id="git-sync-mode" title={tx("Git sync (CI/CD)")} layout="stack">
      <fieldset className="text-sm">
        <legend className="sr-only">{tx("Git sync (CI/CD)")}</legend>
        {(["proposal", "direct"] as const).map((m) => (
          <label key={m} className="mt-1 flex items-start gap-2">
            <input
              type="radio"
              name="git-sync-mode"
              checked={data.mode === m}
              onChange={async () => {
                try {
                  await setMode({ data: { mode: m } });
                  await qc.invalidateQueries({ queryKey: ["governance", "git-sync"] });
                  toast.success(tx("Git sync mode saved."));
                } catch {
                  toast.error(tx("Couldn't save the Git sync mode."));
                }
              }}
            />
            <span>
              {m === "proposal"
                ? tx(
                    "Proposals: ring changes, additions and removals create requests for admin review",
                  )
                : tx("Direct: file changes apply to the radar immediately")}
            </span>
          </label>
        ))}
      </fieldset>
    </SettingsCard>
  );
}
