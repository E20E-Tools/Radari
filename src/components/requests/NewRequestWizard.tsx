import { useEffect, useMemo, useRef, useState } from "react";
import { archyReact } from "@/components/archy/archy-greeting";
import { MoveReasonFields } from "./MoveReasonFields";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileUp,
  ListChecks,
  PenLine,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RingPill } from "@/components/analyze/AnalyzePage";
import { TechCombobox } from "@/components/analyze/parts";
import { RequestAiAdvice } from "@/components/RequestAiAdvice";
import { useAuth } from "@/lib/auth";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { RINGS, RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import { submitTechnologyRequest } from "@/lib/technology-requests.functions";
import { updateRequest } from "@/lib/requests.functions";
import { actOnRequest } from "@/lib/governance.functions";
import { ATTACHMENT_ACCEPT, ATTACHMENT_ERROR, validateAttachment } from "@/lib/governance";
import {
  EDIT_FIELDS,
  EMPTY_REQUEST,
  LONG_MAX,
  REQUEST_KINDS,
  REQUEST_TEMPLATES,
  SHORT_MAX,
  WIZARD_STEPS,
  draftKey,
  isDraftEmpty,
  kindTitle,
  parseDraft,
  serializeDraft,
  similarOpen,
  toSubmit,
  validateDetails,
  type DraftErrors,
  type EditField,
  type RequestDraft,
  type Step,
} from "@/lib/requests";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { FieldError } from "./RequestBits";
import { type RqTone } from "./request-ui";
import { KIND_ICON, fieldClass, uploadAttachment } from "./request-ui";
import { useI18n, type UiText } from "@/lib/i18n";
import { useRequestsLayout } from "./use-requests-layout";

/** Shown under each step name when Settings › Appearance chooses described steps. */
const STEP_HINT: Record<(typeof WIZARD_STEPS)[number], string> = {
  Type: "What kind of change",
  Details: "The technology and your reasons",
  Review: "Check and send",
};
import { RequestDraftCheck } from "@/components/ai-tools/RequestDraftCheck";

const STEP_ICON = { Type: ListChecks, Details: PenLine, Review: ClipboardCheck } as const;
/** Accent per request type on the type tiles (hue only decorates; the title says it). */
const KIND_TONE: Record<string, RqTone> = {
  add: "approved",
  move: "submitted",
  edit: "review",
  remove: "rejected",
};

const RING_MEANING: Record<RingId, UiText> = {
  adopt: "Proven here; recommended for broad use.",
  trial: "Worth pursuing on projects that can handle some risk.",
  assess: "Worth exploring to understand how it affects us.",
  hold: "Proceed with caution; do not start new work with it.",
};

/**
 * Three-step request wizard: Type → Details → Review. New requests autosave per account in this
 * browser; `editing` reuses the same form for an owner's open request (type locked, no autosave).
 */
export function NewRequestWizard({
  existing,
  initialItem = "",
  initialName = "",
  editing,
  onDone,
}: {
  existing: TechnologyRequest[];
  initialItem?: string;
  initialName?: string;
  editing?: { request: TechnologyRequest; draft: RequestDraft } | undefined;
  onDone: (id: string | null) => void;
}) {
  const { user } = useAuth();
  const { t, tx, tl, fmtDate } = useI18n();
  const described = useRequestsLayout().wizardSteps === "described";
  const { items, categories } = useRadarStore();
  const qLabel = useCategoryLabel();
  const qc = useQueryClient();
  const submit = useServerFn(submitTechnologyRequest);
  const update = useServerFn(updateRequest);
  const act = useServerFn(actOnRequest);
  const refs = useMemo(
    () =>
      items.map((i) => ({
        id: i.id,
        name: i.name,
        label: i.name ?? "",
        ring: i.ring,
        quadrant: i.quadrant,
      })),
    [items],
  );
  const key = !editing && user ? draftKey(user.id) : null;
  const [step, setStep] = useState<Step>(editing ? 1 : 0);
  const [d, setD] = useState<RequestDraft>(() => {
    if (editing) return editing.draft;
    const it = refs.find((i) => i.id === initialItem);
    if (it) return { ...EMPTY_REQUEST, kind: "move", itemId: it.id };
    if (initialName) return { ...EMPTY_REQUEST, kind: "add", name: initialName };
    return EMPTY_REQUEST;
  });
  const [restored, setRestored] = useState(false);
  const [touched, setTouched] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Restore an autosaved draft once. When opened from a link (a technology or a name), restore only
  // a draft for that same technology or name, so a half-written move reason is never lost.
  useEffect(() => {
    if (!key) return;
    let saved: ReturnType<typeof parseDraft> = null;
    try {
      saved = parseDraft(localStorage.getItem(key));
    } catch {
      return;
    }
    const matchesLink = initialItem
      ? saved?.draft.itemId === initialItem
      : initialName
        ? saved?.draft.name.trim().toLowerCase() === initialName.trim().toLowerCase()
        : true;
    if (saved && matchesLink && !isDraftEmpty(saved.draft)) {
      setD(saved.draft);
      setStep(saved.step);
      setRestored(true);
    }
  }, [key, initialItem, initialName]);
  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => {
      try {
        if (isDraftEmpty(d)) localStorage.removeItem(key);
        else {
          localStorage.setItem(key, serializeDraft(step, d));
          setSavedAt(new Date());
        }
      } catch {
        /* storage unavailable: drafts simply aren't kept */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [d, step, key]);
  useEffect(() => headingRef.current?.focus(), [step]);

  const errors: DraftErrors = touched ? validateDetails(d, refs) : {};
  const liveErrors = validateDetails(d, refs);
  const current = refs.find((i) => i.id === d.itemId);
  const similar = similarOpen(d, existing).filter((r) => r.id !== editing?.request.id);
  const set = <K extends keyof RequestDraft>(k: K, v: RequestDraft[K]) =>
    setD((p) => ({ ...p, [k]: v }));
  const setChange = (k: EditField, v: string) =>
    setD((p) => ({ ...p, changes: { ...p.changes, [k]: v } }));
  const fieldProps = (k: keyof DraftErrors) => ({
    "aria-invalid": !!errors[k],
    "aria-describedby": errors[k] ? `err-${k}` : undefined,
  });

  const pickItem = (id: string) => {
    const it = refs.find((i) => i.id === id);
    const full = items.find((i) => i.id === id);
    setD((p) => ({
      ...p,
      itemId: id,
      changes:
        p.kind === "edit" && full
          ? {
              description: full.description ?? "",
              rationale: full.rationale ?? "",
              whenToUse: full.whenToUse ?? "",
              teamsUsing: full.teamsUsing ?? "",
            }
          : p.changes,
      ring: p.kind === "move" && it && p.ring === it.ring ? "" : p.ring,
    }));
  };
  const nextFromDetails = () => {
    setTouched(true);
    if (Object.keys(liveErrors).length) {
      const first = Object.keys(liveErrors)[0];
      document.getElementById(`f-${first}`)?.focus();
      return;
    }
    setStep(2);
  };
  const startOver = () => {
    setD(EMPTY_REQUEST);
    setStep(0);
    setTouched(false);
    setFiles([]);
    setRestored(false);
    if (key) localStorage.removeItem(key);
  };

  const send = async () => {
    setTouched(true);
    if (Object.keys(liveErrors).length) return setStep(1);
    setBusy(true);
    setError("");
    try {
      const input = toSubmit(d, refs);
      let id: string;
      if (editing) {
        await update({
          data: { id: editing.request.id, revision: editing.request.revision, request: input },
        });
        id = editing.request.id;
      } else id = String(await submit({ data: input }));
      let failed = 0;
      for (const f of files) {
        try {
          await uploadAttachment(id, f, (name) =>
            act({
              data: {
                id,
                action: "attach",
                reason: name,
                expectedRevision: null,
                assignee: null,
                financial: null,
              },
            }),
          );
        } catch {
          failed++;
        }
      }
      // Clear the sent draft from state too, so a pending autosave cannot bring it back.
      setD(EMPTY_REQUEST);
      setStep(0);
      setTouched(false);
      setFiles([]);
      if (key) localStorage.removeItem(key);
      await qc.invalidateQueries({ queryKey: ["technology-requests"] });
      if (failed)
        toast.warning(
          tx("{n} attachment(s) could not be added. Add them from the request page.", {
            n: failed,
          }),
        );
      else {
        toast.success(editing ? tx("Request updated.") : tx("Request submitted."));
        if (!editing) archyReact("Wave");
      }
      onDone(id);
    } catch (e) {
      setError(
        e instanceof Error && e.message && !/fetch|network/i.test(e.message)
          ? tl(e.message)
          : tx("Could not send the request. Your draft is kept — try again."),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <nav
        aria-label={tx("Request steps")}
        className="rq-hero rounded-2xl border border-border p-3 shadow-sm sm:p-4"
      >
        <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            {tx("Step {n} of {total}", { n: step + 1, total: WIZARD_STEPS.length })}
          </span>
          {savedAt && !editing && (
            <span aria-hidden="true">
              {tx("Draft saved {time}", { time: fmtDate(savedAt, { timeStyle: "short" }) })}
            </span>
          )}
        </div>
        <div aria-hidden="true" className="mb-3 h-1.5 overflow-hidden rounded-full bg-muted">
          <span
            className="rq-grow block h-full rounded-full bg-gradient-to-r from-primary/70 to-primary"
            style={{ width: `${((step + 1) / WIZARD_STEPS.length) * 100}%` }}
          />
        </div>
        <ol className={`grid grid-cols-3 gap-2 ${described ? "items-start" : "items-center"}`}>
          {WIZARD_STEPS.map((label, i) => {
            const SIcon = STEP_ICON[label];
            const now = step === i;
            const done = step > i;
            return (
              <li
                key={label}
                className="flex min-w-0 items-center gap-2"
                aria-current={now ? "step" : undefined}
              >
                <span
                  className={`grid size-9 shrink-0 place-items-center rounded-full border-2 text-sm font-semibold transition-colors ${
                    done
                      ? "border-primary bg-primary text-primary-foreground"
                      : now
                        ? "border-primary bg-card text-primary shadow-md shadow-primary/25"
                        : "border-border bg-card text-muted-foreground"
                  }`}
                >
                  {done ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : now ? (
                    <SIcon className="size-4" aria-hidden="true" />
                  ) : (
                    i + 1
                  )}
                </span>
                <span
                  className={`min-w-0 text-sm ${now ? "font-semibold text-foreground" : done ? "font-medium" : "text-muted-foreground"}`}
                >
                  {tx(label)}
                  {described && (
                    <span className="hidden text-xs font-normal text-muted-foreground sm:block">
                      {tx(STEP_HINT[label])}
                    </span>
                  )}
                  <span className="sr-only">
                    {done ? tx("Completed") : now ? tx("Current step") : tx("Upcoming")}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        {described && (
          <p className="mt-2 text-xs text-muted-foreground sm:hidden">
            {tx(STEP_HINT[WIZARD_STEPS[step] ?? "Type"])}
          </p>
        )}
      </nav>
      {restored && step < 2 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm"
          role="status"
        >
          {tx("We restored your unsent draft.")}
          <Button variant="ghost" size="sm" onClick={startOver}>
            <X className="size-4" /> {tx("Start over")}
          </Button>
        </div>
      )}

      {step === 0 && (
        <section aria-labelledby="w-h0" className="space-y-3">
          <h2
            id="w-h0"
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-xl font-semibold outline-none"
          >
            {tx("What would you like to request?")}
          </h2>
          <div
            className="grid gap-3 sm:grid-cols-2"
            role="radiogroup"
            aria-label={tx("Request type")}
          >
            {REQUEST_KINDS.map((k, ki) => {
              const Icon = KIND_ICON[k.id];
              const on = d.kind === k.id;
              return (
                <button
                  key={k.id}
                  type="button"
                  role="radio"
                  data-rq={KIND_TONE[k.id]}
                  style={{ ["--i" as string]: ki }}
                  aria-checked={on}
                  onClick={() => {
                    setD((p) => ({ ...p, kind: k.id, changes: k.id === p.kind ? p.changes : {} }));
                    setStep(1);
                  }}
                  className={`rq-rise rq-lift rq-hover rq-wash group flex min-h-32 items-start gap-4 rounded-2xl border-2 p-5 text-start shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                    on ? "rq-ring border-transparent" : "border-border"
                  }`}
                >
                  <span className="rq-chip grid size-12 shrink-0 place-items-center rounded-2xl">
                    <Icon className="size-6" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2 font-display text-base font-semibold">
                      {tl(k.title)}
                      {on ? (
                        <Check className="rq-text size-4" aria-hidden="true" />
                      ) : (
                        <ArrowRight
                          className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="mt-1 block text-sm text-muted-foreground">{tl(k.line)}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              {tx("Or start from a template")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {tx("Templates fill in a starting text with [PLACEHOLDERS] for you to replace.")}
            </p>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {REQUEST_TEMPLATES.map((tpl) => (
                <li key={tpl.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setD((p) => ({
                        ...p,
                        kind: tpl.kind,
                        ring: tpl.ring ?? p.ring,
                        reason: p.reason.trim() ? p.reason : tpl.reason,
                        opportunities: p.opportunities.trim()
                          ? p.opportunities
                          : (tpl.opportunities ?? p.opportunities),
                        changes: tpl.kind === p.kind ? p.changes : {},
                      }));
                      setStep(1);
                    }}
                    className="rq-lift flex min-h-14 w-full flex-col items-start rounded-xl border border-border bg-card p-3 text-start text-sm hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <span className="font-medium">{tl(tpl.title)}</span>
                    <span className="text-xs text-muted-foreground">{tl(tpl.line)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {step === 1 && d.kind && (
        <form
          aria-labelledby="w-h1"
          className="space-y-5 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            nextFromDetails();
          }}
        >
          <h2
            id="w-h1"
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-xl font-semibold outline-none"
          >
            {tl(kindTitle(d.kind))}
          </h2>
          {d.kind !== "add" ? (
            <div>
              <span className="text-sm font-medium" id="f-itemId-label">
                {tx("Technology")}
              </span>
              <div id="f-itemId" tabIndex={-1} className="mt-1">
                <TechCombobox
                  options={refs.map((r) => ({ id: r.id, name: r.label }))}
                  value={d.itemId}
                  onChange={pickItem}
                  label={tx("Technology")}
                  placeholder={tx("Search the radar…")}
                />
              </div>
              {current && (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {tx("Currently in")} <RingPill ring={current.ring} /> · {qLabel(current.quadrant)}
                </p>
              )}
              <FieldError id="err-itemId" msg={errors.itemId} />
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium">
                {tx("Technology name")}
                <input
                  id="f-name"
                  className={fieldClass}
                  maxLength={SHORT_MAX}
                  value={d.name}
                  onChange={(e) => set("name", e.target.value)}
                  {...fieldProps("name")}
                />
                <FieldError id="err-name" msg={errors.name} />
              </label>
              <label className="block text-sm font-medium">
                {t("quadrant")}
                <select
                  id="f-quadrant"
                  className={fieldClass}
                  value={d.quadrant}
                  onChange={(e) => set("quadrant", e.target.value)}
                  {...fieldProps("quadrant")}
                >
                  <option value="">{tx("Choose…")}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {qLabel(c.id)}
                    </option>
                  ))}
                </select>
                <FieldError id="err-quadrant" msg={errors.quadrant} />
              </label>
            </div>
          )}

          {similar.length > 0 && (
            <div
              role="status"
              className="flex gap-2 rounded-lg border border-warning/60 bg-warning/10 p-3 text-sm"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div>
                {tx("A similar request is already open:")}{" "}
                {similar.slice(0, 3).map((r, i) => (
                  <span key={r.id}>
                    {i > 0 && ", "}
                    <Link
                      to="/requests/$requestId"
                      params={{ requestId: r.id }}
                      className="font-medium underline"
                    >
                      {tl(kindTitle(r.kind))} — {r.payload.name}
                    </Link>
                  </span>
                ))}
                . {tx("You can still continue.")}
              </div>
            </div>
          )}

          {(d.kind === "add" || d.kind === "move") && (
            <>
              <fieldset>
                <legend className="text-sm font-medium">
                  {d.kind === "move" ? tx("Move to ring") : tx("Proposed ring")}
                </legend>
                <div
                  id="f-ring"
                  tabIndex={-1}
                  className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
                  role="radiogroup"
                  aria-label={t("ring")}
                >
                  {RINGS.map((r) => {
                    const disabled = d.kind === "move" && current?.ring === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        role="radio"
                        aria-checked={d.ring === r}
                        disabled={disabled}
                        onClick={() => set("ring", r)}
                        title={tx(RING_MEANING[r])}
                        style={{ ["--rq" as string]: RING_COLOR_VAR[r] }}
                        className={`rq-edge rq-wash min-h-16 rounded-xl border-2 p-3 ps-4 text-start text-sm transition-colors disabled:opacity-50 ${d.ring === r ? "rq-ring border-transparent" : "border-border hover:border-primary/50"}`}
                      >
                        <span className="flex items-center gap-2 font-semibold">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ background: RING_COLOR_VAR[r] }}
                            aria-hidden="true"
                          />
                          {t(`ring.${r}` as never)}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {disabled ? tx("Current ring") : tx(RING_MEANING[r])}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <FieldError id="err-ring" msg={errors.ring} />
              </fieldset>
              <label className="block text-sm font-medium">
                {d.kind === "move" ? tx("What changed?") : tx("What is it?")}
                <textarea
                  id="f-description"
                  className={`${fieldClass} min-h-20`}
                  maxLength={LONG_MAX}
                  value={d.description}
                  onChange={(e) => set("description", e.target.value)}
                  {...fieldProps("description")}
                />
                <FieldError id="err-description" msg={errors.description} />
              </label>
              <label className="block text-sm font-medium">
                {tx("How would we use it at the company?")}
                <textarea
                  id="f-opportunities"
                  className={`${fieldClass} min-h-20`}
                  maxLength={LONG_MAX}
                  value={d.opportunities}
                  onChange={(e) => set("opportunities", e.target.value)}
                  {...fieldProps("opportunities")}
                />
                <FieldError id="err-opportunities" msg={errors.opportunities} />
              </label>
            </>
          )}

          {d.kind === "edit" && (
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">
                {tx("New text (leave a field empty to keep it unchanged)")}
              </legend>
              {d.itemId ? (
                (Object.keys(EDIT_FIELDS) as EditField[]).map((k) => (
                  <label key={k} className="block text-sm">
                    {tl(EDIT_FIELDS[k])}
                    <textarea
                      id={`f-changes.${k}`}
                      className={`${fieldClass} min-h-16`}
                      maxLength={LONG_MAX}
                      value={d.changes[k] ?? ""}
                      onChange={(e) => setChange(k, e.target.value)}
                    />
                    <FieldError id={`err-changes.${k}`} msg={errors[`changes.${k}`]} />
                  </label>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  {tx("Choose a technology first; its current text is filled in for you.")}
                </p>
              )}
              <span id="f-changes" tabIndex={-1} />
              <FieldError id="err-changes" msg={errors.changes} />
            </fieldset>
          )}

          {d.kind === "move" ? (
            <MoveReasonFields
              value={d.reason}
              onChange={(v) => set("reason", v)}
              itemId={d.itemId}
              toRing={d.ring}
              error={errors.reason}
            />
          ) : (
            <label className="block text-sm font-medium">
              {d.kind === "remove" ? tx("Why should it be removed?") : tx("Why is this needed?")}
              <textarea
                id="f-reason"
                className={`${fieldClass} min-h-20`}
                maxLength={LONG_MAX}
                value={d.reason}
                onChange={(e) => set("reason", e.target.value)}
                {...fieldProps("reason")}
              />
              <FieldError id="err-reason" msg={errors.reason} />
            </label>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              {tx("Your name")}
              <input
                id="f-requesterName"
                className={fieldClass}
                maxLength={SHORT_MAX}
                value={d.requesterName}
                onChange={(e) => set("requesterName", e.target.value)}
                {...fieldProps("requesterName")}
              />
              <FieldError id="err-requesterName" msg={errors.requesterName} />
            </label>
            <label className="block text-sm font-medium">
              {tx("Department")}
              <input
                id="f-department"
                className={fieldClass}
                maxLength={SHORT_MAX}
                value={d.department}
                onChange={(e) => set("department", e.target.value)}
                {...fieldProps("department")}
              />
              <FieldError id="err-department" msg={errors.department} />
            </label>
          </div>
          <div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
              <FileUp className="size-4" aria-hidden="true" /> {tx("Attach files (optional)")}
              <input
                type="file"
                multiple
                accept={ATTACHMENT_ACCEPT}
                className="sr-only"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  const bad = list.filter((f) => validateAttachment(f));
                  setFileError(bad.length ? ATTACHMENT_ERROR : "");
                  setFiles((p) =>
                    [...p, ...list.filter((f) => !validateAttachment(f))].slice(0, 10),
                  );
                  e.target.value = "";
                }}
              />
            </label>
            {fileError && <p className="mt-1 text-xs text-destructive">{tl(fileError)}</p>}
            {files.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2">
                    <span className="break-all">{f.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={tx("Remove {name}", { name: f.name })}
                      onClick={() => setFiles((p) => p.filter((_, j) => j !== i))}
                    >
                      <X className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="sticky bottom-0 z-10 -mx-4 -mb-4 flex flex-wrap items-center justify-between gap-2 rounded-b-2xl border-t border-border bg-card/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:-mb-6 sm:px-6">
            {editing ? (
              <Button type="button" variant="ghost" onClick={() => onDone(null)}>
                {tx("Cancel")}
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setStep(0)}>
                <ArrowLeft className="size-4" /> {tx("Back")}
              </Button>
            )}
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {savedAt
                ? tx("Draft saved {time}", { time: fmtDate(savedAt, { timeStyle: "short" }) })
                : ""}
            </span>
            <Button type="submit">
              {tx("Review")} <ArrowRight className="size-4" />
            </Button>
          </div>
        </form>
      )}

      {step === 2 && d.kind && (
        <section aria-labelledby="w-h2" className="space-y-4">
          <h2
            id="w-h2"
            ref={headingRef}
            tabIndex={-1}
            className="font-display text-xl font-semibold outline-none"
          >
            {tx("Check and send")}
          </h2>
          <dl
            data-rq={KIND_TONE[d.kind]}
            className="rq-edge rq-wash grid gap-3 rounded-2xl border border-border p-5 ps-6 text-sm shadow-sm sm:grid-cols-[10rem_1fr]"
          >
            <dt className="text-muted-foreground">{tx("Type")}</dt>
            <dd>{tl(kindTitle(d.kind))}</dd>
            <dt className="text-muted-foreground">{tx("Technology")}</dt>
            <dd>{d.kind === "add" ? `${d.name} · ${qLabel(d.quadrant)}` : current?.label}</dd>
            {(d.kind === "add" || d.kind === "move") && d.ring && (
              <>
                <dt className="text-muted-foreground">{t("ring")}</dt>
                <dd className="flex items-center gap-2">
                  {current && d.kind === "move" && (
                    <>
                      <RingPill ring={current.ring} /> →
                    </>
                  )}
                  <RingPill ring={d.ring} />
                </dd>
                <dt className="text-muted-foreground">{tx("Description")}</dt>
                <dd className="whitespace-pre-wrap">{d.description}</dd>
                <dt className="text-muted-foreground">{tx("Use at the company")}</dt>
                <dd className="whitespace-pre-wrap">{d.opportunities}</dd>
              </>
            )}
            {d.kind === "edit" &&
              (Object.keys(EDIT_FIELDS) as EditField[])
                .filter((k) => d.changes[k]?.trim())
                .map((k) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{tl(EDIT_FIELDS[k])}</dt>
                    <dd className="whitespace-pre-wrap">{d.changes[k]}</dd>
                  </div>
                ))}
            <dt className="text-muted-foreground">{tx("Reason")}</dt>
            <dd className="whitespace-pre-wrap">{d.reason}</dd>
            <dt className="text-muted-foreground">{tx("From")}</dt>
            <dd>
              {d.requesterName} · {d.department}
            </dd>
            {files.length > 0 && (
              <>
                <dt className="text-muted-foreground">{tx("Files")}</dt>
                <dd>{files.map((f) => f.name).join(", ")}</dd>
              </>
            )}
          </dl>
          {(d.kind === "add" || d.kind === "move") && d.ring && (
            <RequestAiAdvice
              draft={{
                kind: d.kind,
                name: d.kind === "add" ? d.name : (current?.name ?? ""),
                quadrant: d.kind === "add" ? d.quadrant : (current?.quadrant ?? ""),
                ring: d.ring,
                ...(current && d.kind === "move" ? { fromRing: current.ring } : {}),
                description: d.description,
                opportunities: d.opportunities,
                reason: d.reason,
              }}
            />
          )}
          <RequestDraftCheck
            draft={{
              kind: d.kind,
              name: d.kind === "add" ? d.name : (current?.name ?? ""),
              quadrant: d.kind === "add" ? d.quadrant : (current?.quadrant ?? ""),
              ring: d.ring ?? "",
              description: d.description,
              opportunities: d.opportunities,
              reason: d.reason,
              changes: (Object.keys(EDIT_FIELDS) as EditField[])
                .filter((k) => d.changes[k]?.trim())
                .map((k) => `${EDIT_FIELDS[k]}: ${d.changes[k]}`)
                .join("\n"),
            }}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="sticky bottom-0 z-10 flex flex-wrap justify-between gap-2 rounded-2xl border border-border bg-card/95 p-3 shadow-lg backdrop-blur">
            <Button variant="ghost" onClick={() => setStep(1)}>
              <ArrowLeft className="size-4" /> {tx("Edit")}
            </Button>
            <Button size="lg" onClick={() => void send()} disabled={busy}>
              <Send className="size-4" />{" "}
              {busy ? tx("Sending…") : editing ? tx("Save changes") : tx("Send request")}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}

/** Shown after sending: what happens next and when. */
export function SubmittedConfirmation({
  request,
  onAnother,
}: {
  request: TechnologyRequest | undefined;
  onAnother: () => void;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  const { tx } = useI18n();
  useEffect(() => ref.current?.focus(), []);
  const days = request?.stage_due_at
    ? Math.max(1, Math.ceil((new Date(request.stage_due_at).getTime() - Date.now()) / 86_400_000))
    : null;
  return (
    <section className="rq-hero rq-rise mx-auto max-w-2xl space-y-5 rounded-3xl border border-border p-6 text-center shadow-sm sm:p-8">
      <span
        data-rq="approved"
        className="rq-chip rq-pop mx-auto grid size-16 place-items-center rounded-full"
      >
        <CheckCircle2 className="size-9" aria-hidden="true" />
      </span>
      <h2 ref={ref} tabIndex={-1} className="font-display text-2xl font-semibold outline-none">
        {tx("Your request was sent")}
      </h2>
      <p className="text-sm text-muted-foreground">{tx("Here is what happens next.")}</p>
      <ol className="mx-auto max-w-md space-y-0 text-start text-sm">
        {[
          days
            ? days > 1
              ? tx("An administrator reviews it — usually within {n} days.", { n: days })
              : tx("An administrator reviews it — usually within 1 day.")
            : tx("An administrator reviews it."),
          tx("If something is missing they ask you here, and you get a notification."),
          tx("They approve, reject, or send it to the governance committee."),
          tx("Approved changes are applied to the radar and the request shows “Applied”."),
        ].map((line, i, all) => (
          <li
            key={i}
            className="rq-rise relative flex gap-3 pb-4 last:pb-0"
            style={{ ["--i" as string]: i + 2 }}
          >
            {i < all.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute start-[0.9rem] top-8 bottom-0 w-0.5 bg-border"
              />
            )}
            <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              {i + 1}
            </span>
            <span className="pt-1">{line}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap justify-center gap-2">
        {request && (
          <Button asChild>
            <Link to="/requests/$requestId" params={{ requestId: request.id }}>
              {tx("Open the request")}
            </Link>
          </Button>
        )}
        <Button variant="outline" onClick={onAnother}>
          {tx("New request")}
        </Button>
      </div>
    </section>
  );
}
