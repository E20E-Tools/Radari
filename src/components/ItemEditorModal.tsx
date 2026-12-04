import { riyadhToday } from "@/lib/riyadh-date";
import { RequestAiAdvice } from "@/components/RequestAiAdvice";
import type { Dispatch, SetStateAction } from "react";
import { FeatureGate } from "@/lib/feature-provider";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AiSuggest } from "@/components/AiSuggest";
import { GUIDANCE_GROUPS, SECURITY_OPTIONS } from "@/lib/item-guidance";
import { FIELD_LIMITS } from "@/lib/item-field-rules";
import { useTechnologyPolicy } from "@/lib/use-technology-policy";
import { LICENSE_CHOICES, policyErrors, sixMonthLimit } from "@/lib/technology-policy";
import { useAuth } from "@/lib/auth";
import {
  RINGS,
  STATUSES,
  type ChangeStatus,
  type QuadrantId,
  type RadarItem,
  type RingId,
} from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";
import { suggestMoveReason } from "@/lib/ring-move";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
const field =
  "mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";
export function ItemEditorModal({
  draft,
  setDraft,
  isNew,
  moveReason,
  setMoveReason,
  save,
  saving = false,
  error,
}: {
  draft: RadarItem;
  setDraft: Dispatch<SetStateAction<RadarItem | null>>;
  isNew: boolean;
  moveReason: string;
  setMoveReason: (value: string) => void;
  save: () => void;
  saving?: boolean;
  error?: string;
}) {
  const { t, tx, tl } = useI18n();
  const { items, categories } = useRadarStore();
  const catLabel = useCategoryLabel();
  const policy = useTechnologyPolicy();
  const { isAdmin } = useAuth();
  const activePolicy = policy.data?.installed === true;
  const capability = policy.data?.items.find((c) => c.itemId === draft.id);
  const original = items.find((i) => i.id === draft.id) ?? null;
  const canMetadata =
    policy.data?.installed === false ||
    (isNew ? (policy.data?.createQuadrants.length ?? 0) > 0 : capability?.metadata === true);
  const canSecurity = activePolicy && (isNew ? isAdmin : capability?.cybersecurity === true);
  const reviewLimit = isNew ? sixMonthLimit(riyadhToday()) : capability?.reviewLimit;
  const allowedQuadrants = activePolicy
    ? isNew
      ? (policy.data?.createQuadrants ?? [])
      : (capability?.quadrants ?? [])
    : categories.map((c) => c.id);
  const policyProblems = activePolicy ? policyErrors(draft, original, capability) : [];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) setDraft(null);
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[85vh] max-w-3xl overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{isNew ? t("addItem") : t("editItem")}</DialogTitle>
        </DialogHeader>
        {canMetadata && (
          <FeatureGate feature="ai_classify">
            <AiSuggest
              item={isNew ? { name: draft.name } : { id: draft.id, name: draft.name }}
              source={[
                draft.name,
                draft.description,
                draft.tags.length ? `Tags: ${draft.tags.join(", ")}` : "",
              ]
                .filter(Boolean)
                .join("\n")
                .slice(0, 2000)}
              onApply={(s) =>
                setDraft({
                  ...draft,
                  name: draft.name || s.name,
                  quadrant: s.quadrant,
                  ring: s.ring,
                  tags: draft.tags.length ? draft.tags : s.tags,
                  description: s.descriptionEn,
                  rationale: s.rationaleEn,
                })
              }
            />
          </FeatureGate>
        )}
        <fieldset disabled={saving || !canMetadata} className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-muted-foreground">
            {t("name")}
            <input
              className={field}
              value={draft.name}
              maxLength={FIELD_LIMITS.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            {t("quadrant")}
            <select
              className={field}
              value={draft.quadrant}
              disabled={activePolicy && !isNew && !capability?.move}
              onChange={(e) => setDraft({ ...draft, quadrant: e.target.value as QuadrantId })}
            >
              {categories.map(({ id: q }) => (
                <option key={q} value={q} disabled={!allowedQuadrants.includes(q)}>
                  {tl(catLabel(q))}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            {t("ring")}
            <select
              className={field}
              value={draft.ring}
              disabled={activePolicy && !isNew && !capability?.move}
              onChange={(e) => setDraft({ ...draft, ring: e.target.value as RingId })}
            >
              {RINGS.map((r) => (
                <option key={r} value={r}>
                  {t(`ring.${r}` as never)}
                </option>
              ))}
            </select>
            {(() => {
              const prev = items.find((i) => i.id === draft.id);
              if (!prev || (prev.ring === draft.ring && prev.quadrant === draft.quadrant))
                return null;
              const suggestion = moveReason.trim() ? null : suggestMoveReason(draft.rationale);
              return (
                <>
                  <input
                    className={field}
                    maxLength={300}
                    value={moveReason}
                    aria-label={tx("Reason for ring or section move")}
                    onChange={(e) => setMoveReason(e.target.value)}
                    placeholder={tx("Reason for ring or section move")}
                  />
                  {suggestion && (
                    <button
                      type="button"
                      className="mt-1 min-h-11 text-start text-xs font-medium text-primary underline-offset-2 hover:underline"
                      onClick={() => setMoveReason(suggestion)}
                    >
                      {tx("Start from the rationale")}
                    </button>
                  )}
                </>
              );
            })()}
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            {t("status")}
            <select
              className={field}
              value={draft.status}
              disabled
              title={tx("Status is set automatically from ring moves")}
              onChange={(e) => setDraft({ ...draft, status: e.target.value as ChangeStatus })}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}` as never)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            {tx("Fixed label (English)")}
            <input
              className={field}
              placeholder={tx("Strategic")}
              value={draft.badge ?? ""}
              maxLength={FIELD_LIMITS.badge}
              onChange={(e) => setDraft({ ...draft, badge: e.target.value })}
            />
          </label>
          <label className="text-xs font-medium text-muted-foreground">
            {t("tagsField")}
            <input
              className={field}
              value={draft.tags.join(", ")}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  tags: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
          <label className="text-xs font-medium text-muted-foreground sm:col-span-2">
            {t("description")}
            <textarea
              className={field}
              rows={2}
              value={draft.description}
              maxLength={FIELD_LIMITS.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          {isNew && (
            <div className="sm:col-span-2">
              <RequestAiAdvice
                draft={{
                  kind: "add",
                  name: draft.name,
                  quadrant: draft.quadrant,
                  ring: draft.ring,
                  description: draft.description,
                }}
              />
            </div>
          )}
          <label className="text-xs font-medium text-muted-foreground sm:col-span-2">
            {t("rationaleEn")}
            <textarea
              className={field}
              rows={2}
              value={draft.rationale}
              maxLength={FIELD_LIMITS.rationale}
              onChange={(e) => setDraft({ ...draft, rationale: e.target.value })}
            />
          </label>
        </fieldset>

        {GUIDANCE_GROUPS.map((g) => (
          <fieldset key={g.title} className="mt-5 rounded-lg border border-border p-3" dir="ltr">
            <legend className="px-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              {tl(g.title)}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {g.fields.map((f) => {
                const value = draft[f.key] ?? "";
                const set = (v: string) => setDraft({ ...draft, [f.key]: v || undefined });
                return (
                  <label
                    key={f.key}
                    className={`text-xs font-medium text-muted-foreground ${f.kind === "long" ? "sm:col-span-2" : ""}`}
                  >
                    {tl(f.label)}
                    {f.kind === "long" ? (
                      <textarea
                        disabled={saving || !canMetadata}
                        className={field}
                        rows={2}
                        maxLength={FIELD_LIMITS[f.key]}
                        value={value}
                        onChange={(e) => set(e.target.value)}
                      />
                    ) : f.kind === "security" ? (
                      <select
                        aria-label={tl(f.label)}
                        disabled={saving || !canSecurity}
                        className={field}
                        value={value}
                        onChange={(e) => set(e.target.value)}
                      >
                        {SECURITY_OPTIONS.map((o) => (
                          <option key={o} value={o}>
                            {o || "—"}
                          </option>
                        ))}
                      </select>
                    ) : f.key === "license" ? (
                      <div>
                        {value && !LICENSE_CHOICES.some((v) => v === value) && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {tx("Current license: {value} — classification pending", { value })}
                          </p>
                        )}
                        <select
                          aria-label={tl(f.label)}
                          className={field}
                          disabled={saving || !canMetadata || !activePolicy}
                          value={LICENSE_CHOICES.some((v) => v === value) ? value : ""}
                          onChange={(e) => set(e.target.value)}
                        >
                          <option value="" disabled>
                            {tx("Choose license")}
                          </option>
                          {LICENSE_CHOICES.map((v) => (
                            <option key={v} value={v}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <input
                        disabled={
                          saving ||
                          !canMetadata ||
                          (activePolicy && f.key === "nextReviewDate" && !reviewLimit)
                        }
                        max={
                          f.key === "nextReviewDate" && activePolicy
                            ? (reviewLimit ?? undefined)
                            : undefined
                        }
                        className={field}
                        type={f.kind === "date" ? "date" : f.kind === "url" ? "url" : "text"}
                        maxLength={FIELD_LIMITS[f.key]}
                        placeholder={f.placeholder}
                        value={value}
                        onChange={(e) => set(e.target.value)}
                      />
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}

        {!activePolicy && (
          <p className="mt-4 text-sm text-muted-foreground">
            {tx(
              "License classification and Cybersecurity Approval permissions are pending activation.",
            )}
          </p>
        )}
        {original && original.ring !== draft.ring && canMetadata && (
          <RequestAiAdvice
            draft={{
              kind: "move",
              name: original.name,
              quadrant: draft.quadrant,
              ring: draft.ring,
              fromRing: original.ring,
              description: original.description,
              reason: moveReason,
            }}
          />
        )}
        {policy.error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {tx("Could not verify technology permissions. Try again before saving.")}
          </p>
        )}
        {activePolicy && capability?.reviewLimit && (
          <p className="mt-4 text-sm text-muted-foreground">
            {tx("Review deadline: {reviewLimit}", { reviewLimit: capability.reviewLimit })}
          </p>
        )}
        {policyProblems.length > 0 && (
          <p role="alert" className="mt-4 whitespace-pre-line text-sm text-destructive">
            {policyProblems.join("\n")}
          </p>
        )}

        {error && (
          <p role="alert" className="mt-4 whitespace-pre-line text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2" aria-busy={saving}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDraft(null)}
            type="button"
            disabled={saving}
          >
            {t("cancel")}
          </Button>
          <Button
            variant="default"
            size="default"
            onClick={save}
            type="button"
            disabled={
              saving ||
              policy.isPending ||
              !!policy.error ||
              (!canMetadata && !canSecurity) ||
              policyProblems.length > 0
            }
          >
            {saving ? tx("Saving…") : t("save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
