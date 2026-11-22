import { safeUrl } from "@/lib/item-guidance";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import {
  assessmentToCsv,
  computeWeightedScore,
  evidenceWarnings,
  validateScore,
  type AssessmentCriterion,
  type TechAssessment,
} from "@/lib/assessments";
import {
  listAssessments,
  listCriteria,
  saveAssessment,
  setAssessmentStatus,
} from "@/lib/assessments.functions";
import type { RadarItem } from "@/lib/radar-types";

function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function AssessmentPanel({ item }: { item: RadarItem }) {
  const { t } = useI18n();
  const { user, canEdit, isAdmin } = useAuth();
  const [criteria, setCriteria] = useState<AssessmentCriterion[]>([]);
  const [assessments, setAssessments] = useState<TechAssessment[]>([]);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Form state
  const [rationale, setRationale] = useState("");
  const [evidence, setEvidence] = useState("");
  const [nextReview, setNextReview] = useState("");
  const [scores, setScores] = useState<Record<string, { score: number; note: string }>>({});

  const load = useCallback(() => {
    if (!user) return;
    void listCriteria({})
      .then(setCriteria)
      .catch(() => setCriteria([]));
    void listAssessments({ data: { itemId: item.id } })
      .then(setAssessments)
      .catch(() => setAssessments([]));
  }, [item.id, user]);
  useEffect(load, [load]);

  const latest = assessments[0] ?? null;
  const active = useMemo(
    () => criteria.filter((c) => c.active).sort((a, b) => a.sort - b.sort),
    [criteria],
  );
  const liveScore = useMemo(
    () =>
      computeWeightedScore(
        criteria,
        Object.entries(scores).map(([k, v]) => ({ criterionKey: k, score: v.score, note: v.note })),
      ),
    [criteria, scores],
  );

  if (!user) return null;

  const startEdit = (base: TechAssessment | null) => {
    setRationale(base?.rationale ?? "");
    setEvidence((base?.evidenceLinks ?? []).join("\n"));
    setNextReview(base?.nextReviewDate ?? "");
    const s: Record<string, { score: number; note: string }> = {};
    for (const c of active) {
      const old = base?.scores.find((x) => x.criterionKey === c.key);
      s[c.key] = { score: old?.score ?? 3, note: old?.note ?? "" };
    }
    setScores(s);
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const links = evidence
        .split("\n")
        .map((u) => u.trim())
        .filter(Boolean);
      await saveAssessment({
        data: {
          itemId: item.id,
          rationale: rationale.trim(),
          evidenceLinks: links,
          nextReviewDate: nextReview || null,
          scores,
          assessmentId: latest && latest.status !== "approved" ? latest.id : null,
        },
      });
      setEditing(false);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const transition = async (id: string, status: "in_review" | "approved" | "draft") => {
    setBusy(true);
    setError(null);
    try {
      await setAssessmentStatus({ data: { assessmentId: id, status } });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const warnings = latest ? evidenceWarnings(latest, criteria) : [];

  return (
    <section className="mt-6 border-t border-border pt-4" aria-label={t("assess.title")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-card-foreground">{t("assess.title")}</h3>
        {latest && (
          <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
            {t(`assess.status.${latest.status}` as never)}
          </span>
        )}
      </div>

      {!latest && !editing && (
        <p className="mt-2 text-sm text-muted-foreground">{t("assess.empty")}</p>
      )}

      {latest && !editing && (
        <div className="mt-3 space-y-2">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-card-foreground">
              {latest.weightedScore === null ? "—" : latest.weightedScore.toFixed(2)}
            </span>
            <span className="text-xs text-muted-foreground">{t("assess.weighted")} / 5</span>
          </div>
          <ul className="space-y-1.5">
            {active.map((c) => {
              const s = latest.scores.find((x) => x.criterionKey === c.key);
              return (
                <li key={c.key} className="text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">
                      {c.nameEn} ({c.weight}%)
                    </span>
                    <span className="font-medium text-card-foreground">{s ? s.score : "—"}</span>
                  </div>
                  <div className="mt-0.5 h-1.5 rounded-full bg-muted">
                    <div
                      className="h-1.5 rounded-full bg-primary"
                      style={{ width: `${s ? (s.score / 5) * 100 : 0}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          {warnings.length > 0 && (
            <ul className="space-y-1 rounded-md border border-border bg-muted/40 p-2" role="status">
              {warnings.map((w) => (
                <li key={w} className="text-xs text-muted-foreground">
                  ⚠ {t(`assess.warn.${w}` as never)}
                </li>
              ))}
            </ul>
          )}
          {latest.evidenceLinks.length > 0 && (
            <ul className="space-y-1">
              {latest.evidenceLinks
                .filter((u) => safeUrl(u))
                .map((u) => (
                  <li key={u}>
                    <a
                      href={u}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all text-xs text-primary underline"
                    >
                      {u}
                    </a>
                  </li>
                ))}
            </ul>
          )}
          {latest.rationale && <p className="text-xs text-muted-foreground">{latest.rationale}</p>}
          {latest.nextReviewDate && (
            <p className="text-xs text-muted-foreground">
              {t("assess.nextReview")}: {latest.nextReviewDate}
            </p>
          )}
          <p className="text-[11px] italic text-muted-foreground">{t("assess.disclaimer")}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                downloadCsv(
                  `assessment-${item.id}.csv`,
                  assessmentToCsv(latest, criteria, item.name),
                )
              }
            >
              {t("assess.exportCsv")}
            </Button>
            {canEdit && latest.status !== "approved" && (
              <Button size="sm" variant="outline" onClick={() => startEdit(latest)}>
                {t("assess.edit")}
              </Button>
            )}
            {canEdit && latest.status === "draft" && (latest.assessorId === user.id || isAdmin) && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => transition(latest.id, "in_review")}
              >
                {t("assess.submit")}
              </Button>
            )}
            {isAdmin && latest.status === "in_review" && (
              <>
                <Button size="sm" disabled={busy} onClick={() => transition(latest.id, "approved")}>
                  {t("assess.approve")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => transition(latest.id, "draft")}
                >
                  {t("assess.return")}
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {canEdit && !editing && (!latest || latest.status === "approved") && (
        <Button
          size="sm"
          variant="outline"
          className="mt-2 print:hidden"
          onClick={() => startEdit(null)}
        >
          {t("assess.new")}
        </Button>
      )}

      {editing && (
        <div className="mt-3 space-y-3">
          {active.map((c) => (
            <div key={c.key} className="space-y-1">
              <label
                className="text-xs font-medium text-card-foreground"
                htmlFor={`score-${c.key}`}
              >
                {c.nameEn} ({c.weight}%) — {t("assess.score")}
              </label>
              <div className="flex gap-2">
                <select
                  id={`score-${c.key}`}
                  className="rounded-md border border-border bg-background px-2 py-1 text-sm"
                  value={scores[c.key]?.score ?? 3}
                  onChange={(e) =>
                    setScores((s) => ({
                      ...s,
                      [c.key]: { score: Number(e.target.value), note: s[c.key]?.note ?? "" },
                    }))
                  }
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <input
                  className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-sm"
                  placeholder={t("assess.note")}
                  value={scores[c.key]?.note ?? ""}
                  maxLength={1000}
                  onChange={(e) =>
                    setScores((s) => ({
                      ...s,
                      [c.key]: { score: s[c.key]?.score ?? 3, note: e.target.value },
                    }))
                  }
                />
              </div>
            </div>
          ))}
          <div className="space-y-1">
            <label className="text-xs font-medium text-card-foreground" htmlFor="assess-rationale">
              {t("assess.rationaleLabel")}
            </label>
            <textarea
              id="assess-rationale"
              className="w-full rounded-md border border-border bg-background px-2 py-1 text-sm"
              rows={3}
              maxLength={4000}
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-card-foreground" htmlFor="assess-evidence">
              {t("assess.evidence")}
            </label>
            <textarea
              id="assess-evidence"
              className="w-full rounded-md border border-border bg-background px-2 py-1 text-sm ltr:text-left"
              rows={2}
              dir="ltr"
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-card-foreground" htmlFor="assess-review">
              {t("assess.nextReview")}
            </label>
            <input
              id="assess-review"
              type="date"
              className="rounded-md border border-border bg-background px-2 py-1 text-sm"
              value={nextReview}
              onChange={(e) => setNextReview(e.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("assess.weighted")}: {liveScore === null ? "—" : liveScore.toFixed(2)} / 5
          </p>
          {error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={
                busy ||
                rationale.trim().length < 3 ||
                !Object.values(scores).every((s) => validateScore(s.score))
              }
              onClick={() => void save()}
            >
              {t("save")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
              {t("cancel")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
