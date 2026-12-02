import { useState } from "react";
import { Check, ExternalLink } from "lucide-react";
import { useRadarStore } from "@/lib/radar-store";
import { useFeatures } from "@/lib/feature-provider";
import {
  GOVCOM_LAYOUT_INFO,
  TECH_PAGE_LAYOUT_INFO,
  type GovcomLayout,
  type TechPageLayout,
} from "@/lib/page-layouts";
import {
  ACTIVITY_VIEW_INFO,
  FILTER_STYLE_INFO,
  QUEUE_VIEW_INFO,
  WIZARD_STEPS_INFO,
  type ActivityView,
  type FilterStyle,
  type QueueView,
  type RequestsLayout,
  type WizardSteps,
} from "@/lib/requests-layout";
import {
  ATTENDANCE_INFO,
  EXECUTION_INFO,
  MEETING_STEP_INFO,
  MINUTES_INFO,
  TARGET_INFO,
  TEAM_INFO,
  type GovcomParts,
} from "@/lib/govcom-parts";
import { DAILY_INFO, FIGURE_INFO, MIX_INFO, type ReportsViews } from "@/lib/reports-views";
import {
  defaultsFor,
  exportLayouts,
  importLayouts,
  type LayoutArea,
  type LayoutChoices,
} from "@/lib/page-layout-bundle";
import { downloadText } from "@/lib/analyze";
import type { SiteLookApi } from "./use-site-look";

const dark = "bg-[oklch(0.25_0.04_160)]";
const box = "rounded-sm border border-border bg-card";
const bar = "rounded-sm bg-muted-foreground/30";

/** Tiny decorative previews (tokens only). */
function TechMock({ id }: { id: TechPageLayout }) {
  return (
    <div className="h-24 overflow-hidden bg-muted/40 p-2" aria-hidden="true">
      {id === "classic" && (
        <div className={`grid h-full grid-cols-[2fr_1fr] gap-1 p-1 ${box}`}>
          <div className="space-y-1">
            <div className="h-3 w-3/4 rounded-sm bg-foreground/60" />
            <div className={`h-2 ${bar}`} />
            <div className="h-6 rounded-sm bg-primary/15" />
          </div>
          <div className={`${box}`} />
        </div>
      )}
      {id === "brief" && (
        <div className="flex h-full flex-col gap-1">
          <div className={`h-9 rounded-sm ${dark}`} />
          <div className="-mt-3 grid grid-cols-4 gap-1 px-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-5 ${box}`} />
            ))}
          </div>
          <div className="grid flex-1 grid-cols-[1fr_3fr] gap-1">
            <div className={bar} />
            <div className={box} />
          </div>
        </div>
      )}
      {id === "dossier" && (
        <div className="grid h-full grid-cols-[2fr_1fr] gap-1.5">
          <div className="space-y-1">
            <div className="h-4 w-4/5 rounded-sm bg-foreground/70" />
            <div className="grid grid-cols-2 overflow-hidden rounded-sm">
              <div className="h-6 bg-success/60" />
              <div className="h-6 bg-destructive/30" />
            </div>
            <div className="h-0.5 bg-foreground/70" />
            <div className={`h-2 ${bar}`} />
          </div>
          <div className={`rounded-sm ${dark}`} />
        </div>
      )}
      {id === "board" && (
        <div className="grid h-full grid-cols-4 grid-rows-2 gap-1">
          <div className={`col-span-2 row-span-2 rounded-sm ${dark}`} />
          <div className={box} />
          <div className={`${box} bg-warning/20`} />
          <div className={`col-span-2 ${box} bg-success/20`} />
        </div>
      )}
    </div>
  );
}

function GovMock({ id }: { id: GovcomLayout }) {
  return (
    <div className="h-24 overflow-hidden bg-muted/40 p-2" aria-hidden="true">
      {id === "classic" && (
        <div className="flex h-full flex-col gap-1">
          <div className="flex gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className={`h-2 flex-1 ${bar}`} />
            ))}
          </div>
          <div className="grid grid-cols-6 gap-0.5">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className={`h-4 ${box}`} />
            ))}
          </div>
          <div className={`flex-1 ${box}`} />
        </div>
      )}
      {id === "mission" && (
        <div className="grid h-full grid-cols-[1fr_4fr] gap-1">
          <div className={`rounded-sm ${dark}`} />
          <div className="flex flex-col gap-1">
            <div className={`h-6 rounded-sm ${dark}`} />
            <div className="grid flex-1 grid-cols-6 gap-0.5">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className={`${box} ${i === 0 ? "bg-success/25" : ""}`} />
              ))}
            </div>
          </div>
        </div>
      )}
      {id === "boardroom" && (
        <div className="grid h-full grid-cols-[2fr_1fr] gap-1">
          <div className={`flex flex-col gap-1 p-1 ${box}`}>
            <div className="h-2.5 w-1/2 rounded-sm bg-foreground/60" />
            <div className={`h-4 ${box}`} />
            <div className={`h-4 ${box}`} />
          </div>
          <div className={`rounded-sm ${dark}`} />
        </div>
      )}
    </div>
  );
}

function Cards<T extends string>({
  legend,
  info,
  value,
  onChange,
  Mock,
  previewHref,
}: {
  legend: string;
  info: { id: T; name: string; description: string }[];
  value: T;
  onChange: (v: T) => void;
  Mock: (p: { id: T }) => React.ReactElement;
  /** Page that shows this layout via `?layout=`; null when there is nothing to open. */
  previewHref: (id: T) => string | null;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-foreground">{legend}</legend>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {info.map((l) => {
          const on = l.id === value;
          const href = previewHref(l.id);
          return (
            <div key={l.id} className="space-y-1.5">
              <label
                className={`relative block cursor-pointer overflow-hidden rounded-xl border bg-card text-start transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring ${
                  on
                    ? "border-primary ring-1 ring-primary"
                    : "border-border hover:border-primary/60"
                }`}
              >
                <input
                  type="radio"
                  name={legend}
                  value={l.id}
                  checked={on}
                  onChange={() => onChange(l.id)}
                  className="sr-only"
                />
                <Mock id={l.id} />
                <span className="block p-3">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-card-foreground">
                    {on && <Check className="size-4 text-primary" aria-hidden="true" />}
                    {l.name}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">{l.description}</span>
                </span>
              </label>
              {href && (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1 px-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  Preview {l.name}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              )}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

function QueueMock({ id }: { id: QueueView }) {
  return (
    <div className="h-24 overflow-hidden bg-muted/40 p-2" aria-hidden="true">
      {id === "list" && (
        <div className="space-y-1">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`flex h-4 items-center gap-1 px-1 ${box}`}>
              <div className="size-2 rounded-sm bg-primary/40" />
              <div className={`h-1.5 w-1/2 ${bar}`} />
            </div>
          ))}
        </div>
      )}
      {id === "inbox" && (
        <div className="space-y-1.5">
          {[0, 1].map((g) => (
            <div key={g} className={box}>
              <div className="h-3 rounded-t-sm bg-muted" />
              {[0, 1].map((i) => (
                <div key={i} className="flex h-3.5 items-center justify-between px-1">
                  <div className={`h-1.5 w-1/3 ${bar}`} />
                  <div className="h-2 w-5 rounded-sm border border-primary/60" />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {id === "board" && (
        <div className="grid h-full grid-cols-4 gap-1">
          {[3, 2, 1, 2].map((n, c) => (
            <div key={c} className="space-y-1 rounded-sm bg-muted p-0.5">
              {Array.from({ length: n }, (_, i) => (
                <div key={i} className={`h-4 ${box}`} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FilterMock({ id }: { id: FilterStyle }) {
  return (
    <div className="flex h-24 flex-col gap-2 bg-muted/40 p-3" aria-hidden="true">
      {id === "pills" ? (
        <div className="flex flex-wrap gap-1">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className={`h-3 w-9 rounded-full border ${i === 0 ? "border-primary bg-primary/15" : "border-border bg-card"}`}
            />
          ))}
        </div>
      ) : (
        <div className="flex gap-1">
          <div className="h-4 w-12 rounded-sm border border-border bg-card" />
          <div className="h-4 w-10 rounded-sm border border-dashed border-border" />
          <div className="h-4 w-10 rounded-sm border border-dashed border-border" />
        </div>
      )}
      <div className={`h-4 ${box}`} />
      <div className={`h-4 ${box}`} />
    </div>
  );
}

function ActivityMock({ id }: { id: ActivityView }) {
  return (
    <div className="h-24 space-y-1.5 bg-muted/40 p-3" aria-hidden="true">
      {id === "tabs" && (
        <div className="flex gap-1">
          <div className="h-3 w-10 rounded-sm bg-card shadow-sm" />
          <div className={`h-3 w-10 ${bar}`} />
          <div className={`h-3 w-10 ${bar}`} />
        </div>
      )}
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-1.5">
          <div className="size-2.5 rounded-full border border-primary" />
          <div className={`h-2 flex-1 ${bar}`} />
        </div>
      ))}
    </div>
  );
}

function StepsMock({ id }: { id: WizardSteps }) {
  return (
    <div className="flex h-24 items-start gap-2 bg-muted/40 p-3" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-1 items-start gap-1">
          <div
            className={`size-4 shrink-0 rounded-full border ${i === 0 ? "border-primary bg-primary" : "border-border bg-card"}`}
          />
          <div className="flex-1 space-y-1">
            <div className="h-2 w-3/4 rounded-sm bg-foreground/50" />
            {id === "described" && <div className={`h-1.5 ${bar}`} />}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Settings › Appearance › Page layouts › Requests: each part chosen separately, previewable. */
function RequestsLayoutPicker({ site }: { site: SiteLookApi }) {
  const value = site.draft.requestsLayout;
  const set = (patch: Partial<RequestsLayout>) =>
    site.set("requestsLayout", { ...value, ...patch });
  const preview = (tab: string, key: string, id: string) =>
    `/requests?tab=${tab}&${key}=${encodeURIComponent(id)}`;
  return (
    <div className="space-y-4 rounded-xl border border-border p-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Requests page</h3>
          <ResetButton site={site} area="requests" label="requests page" />
        </div>
        <p className="text-xs text-muted-foreground">
          Choose each part separately. Reviewing still opens the same review panel, so every
          decision keeps its required reason and checks.
        </p>
      </div>
      <Cards
        legend="Review queue"
        info={QUEUE_VIEW_INFO}
        value={value.queue}
        onChange={(v) => set({ queue: v })}
        Mock={QueueMock}
        previewHref={(id) => preview("review", "queue", id)}
      />
      <Cards
        legend="Review queue filters"
        info={FILTER_STYLE_INFO}
        value={value.filters}
        onChange={(v) => set({ filters: v })}
        Mock={FilterMock}
        previewHref={(id) => preview("review", "filters", id)}
      />
      <Cards
        legend="Request timeline"
        info={ACTIVITY_VIEW_INFO}
        value={value.activity}
        onChange={(v) => set({ activity: v })}
        Mock={ActivityMock}
        previewHref={(id) => preview("review", "activity", id)}
      />
      <Cards
        legend="New request steps"
        info={WIZARD_STEPS_INFO}
        value={value.wizardSteps}
        onChange={(v) => set({ wizardSteps: v })}
        Mock={StepsMock}
        previewHref={(id) => preview("new", "wizardSteps", id)}
      />
      <label className="flex min-h-11 items-start gap-3 rounded-lg border border-border p-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={value.decisionLog}
          onChange={(e) => set({ decisionLog: e.target.checked })}
        />
        <span>
          <span className="font-medium">Decision log for admins</span>
          <span className="block text-xs text-muted-foreground">
            A table of reviewer decisions under each request&apos;s timeline (admins only).
          </span>
        </span>
      </label>
    </div>
  );
}

/** One generic mock for GovCom parts: the chosen idea in a few shapes. */
function PartMock({ id }: { id: string }) {
  return (
    <div
      className="flex h-24 items-center justify-center gap-1.5 bg-muted/40 p-3"
      aria-hidden="true"
    >
      {id === "track" ? (
        <div className="relative h-1 w-full rounded-full bg-muted-foreground/30">
          <div className="h-full w-1/2 rounded-full bg-primary" />
          {[0, 25, 50, 75, 100].map((l) => (
            <span
              key={l}
              className={`absolute -top-1.5 size-4 -translate-x-1/2 rounded-full border-2 bg-card ${l <= 50 ? "border-primary" : "border-border"}`}
              style={{ left: `${l}%` }}
            />
          ))}
        </div>
      ) : id === "faces" || id === "cards" ? (
        [0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className={`grid size-8 place-items-center rounded-full border-2 ${i < 2 ? "border-success" : "border-border"} bg-card`}
          >
            <div className="h-1.5 w-3 rounded-sm bg-foreground/50" />
          </div>
        ))
      ) : id === "timeline" ? (
        <div className="w-full space-y-1.5">
          {[
            [0, 50],
            [25, 60],
            [40, 45],
          ].map(([l, w], i) => (
            <div key={i} className="relative h-3 rounded-sm bg-muted">
              <div
                className="absolute inset-y-0 rounded-sm bg-primary/40"
                style={{ left: `${l}%`, width: `${w}%` }}
              />
            </div>
          ))}
        </div>
      ) : id === "rings" ? (
        [70, 40, 100].map((v) => (
          <div
            key={v}
            className="size-10 rounded-full border-4 border-primary/60"
            style={{ borderRightColor: v < 100 ? "var(--muted)" : undefined }}
          />
        ))
      ) : (
        <div className="w-full space-y-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className={`h-3 ${box}`} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Puts imported or default choices into the draft (saved only with Save). */
function applyChoices(site: SiteLookApi, c: Partial<LayoutChoices>) {
  for (const k of Object.keys(c) as (keyof LayoutChoices)[]) {
    const v = c[k];
    if (v !== undefined) site.set(k, v as never);
  }
}

function ResetButton({
  site,
  area,
  label,
}: {
  site: SiteLookApi;
  area: LayoutArea;
  label: string;
}) {
  return (
    <button
      type="button"
      className="min-h-8 rounded-md px-2 text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      onClick={() => applyChoices(site, defaultsFor(area))}
    >
      Reset {label} to default
    </button>
  );
}

/** Export and import of every page layout choice as one JSON file. */
function LayoutFileBar({ site }: { site: SiteLookApi }) {
  const [status, setStatus] = useState("");
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const r = importLayouts(await file.text());
    if (r.ok) {
      applyChoices(site, r.choices);
      setStatus("Imported into the draft. Review the choices below, then press Save to keep them.");
    } else setStatus(r.error);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border p-3">
      <button
        type="button"
        className="inline-flex min-h-9 items-center rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-accent"
        onClick={() => {
          downloadText(
            exportLayouts(site.draft),
            `page-layouts-${new Date().toISOString().slice(0, 10)}.json`,
            "application/json;charset=utf-8",
          );
          setStatus("Exported the choices shown below (including unsaved ones).");
        }}
      >
        Export choices
      </button>
      <label className="inline-flex min-h-9 cursor-pointer items-center rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
        Import choices
        <input
          type="file"
          accept="application/json,.json"
          className="sr-only"
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      <p role="status" className="text-xs text-muted-foreground">
        {status || "Save a copy of these layout choices, or load one; nothing is saved until Save."}
      </p>
    </div>
  );
}

/** Small drawings for the reports choices (tokens only). */
function ReportMock({ id }: { id: string }) {
  return (
    <div className="flex h-24 items-end justify-center gap-1 bg-muted/40 p-3" aria-hidden="true">
      {id === "heatmap" ? (
        <div className="grid grid-flow-col grid-rows-4 gap-0.5">
          {Array.from({ length: 36 }, (_, i) => (
            <span
              key={i}
              className={`size-2.5 rounded-[2px] ${["bg-muted", "bg-primary/25", "bg-primary/50", "bg-primary"][(i * 7) % 4]}`}
            />
          ))}
        </div>
      ) : id === "waffle" ? (
        <div className="grid grid-cols-8 gap-0.5">
          {Array.from({ length: 24 }, (_, i) => (
            <span
              key={i}
              className="size-3 rounded-[2px]"
              style={{
                backgroundColor: [
                  "var(--ring-adopt)",
                  "var(--ring-trial)",
                  "var(--ring-assess)",
                  "var(--ring-hold)",
                ][Math.floor(i / 6)],
              }}
            />
          ))}
        </div>
      ) : id === "trend" || id === "cards" ? (
        [0, 1, 2].map((i) => (
          <div key={i} className={`flex h-16 w-16 flex-col justify-between p-1.5 ${box}`}>
            <div className="h-3 w-8 rounded-sm bg-foreground/60" />
            {id === "trend" && (
              <svg viewBox="0 0 40 12" className="h-3 w-full text-primary">
                <polyline
                  points="0,10 10,6 20,8 30,2 40,4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
              </svg>
            )}
          </div>
        ))
      ) : (
        [40, 70, 30, 90, 55, 65, 20].map((h, i) => (
          <div key={i} className="w-3 rounded-t-sm bg-primary/60" style={{ height: `${h}%` }} />
        ))
      )}
    </div>
  );
}

/** Settings › Appearance › Page layouts › Reports: figures and charts, previewable. */
function ReportsViewsPicker({ site }: { site: SiteLookApi }) {
  const value = site.draft.reportsViews;
  // Visitor figures and the daily chart live on the Visitors tab, which needs visitor analytics.
  const visitors = useFeatures().allowed("visitor_analytics");
  const set = (patch: Partial<ReportsViews>) => site.set("reportsViews", { ...value, ...patch });
  const preview = (part: keyof ReportsViews, id: string) =>
    `/manage?section=activity&tab=reports&rview=${part}:${id}`;
  return (
    <div className="space-y-4 rounded-xl border border-border p-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Reports</h3>
          <ResetButton site={site} area="reports" label="reports" />
        </div>
        <p className="text-xs text-muted-foreground">
          Choose how figures and charts are drawn. Report data, filters and exports stay the same.
        </p>
      </div>
      <Cards
        legend="Visitor figures"
        info={FIGURE_INFO}
        value={value.figures}
        onChange={(v) => set({ figures: v })}
        Mock={ReportMock}
        previewHref={(id) => (visitors ? preview("figures", id) : null)}
      />
      <Cards
        legend="Daily activity"
        info={DAILY_INFO}
        value={value.daily}
        onChange={(v) => set({ daily: v })}
        Mock={ReportMock}
        previewHref={(id) => (visitors ? preview("daily", id) : null)}
      />
      <Cards
        legend="Technologies per quadrant"
        info={MIX_INFO}
        value={value.mix}
        onChange={(v) => set({ mix: v })}
        Mock={ReportMock}
        previewHref={(id) => preview("mix", id)}
      />
      <label className="flex min-h-11 items-start gap-3 rounded-lg border border-border p-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={value.quarterCompare}
          onChange={(e) => set({ quarterCompare: e.target.checked })}
        />
        <span>
          <span className="font-medium">Compare quarters</span>
          <span className="block text-xs text-muted-foreground">
            Paired bars of technologies that entered a ring (added or moved) this quarter and last,
            by the quadrant they are in now (Radar analysis).
          </span>
        </span>
      </label>
    </div>
  );
}

/** Settings › Appearance › Page layouts › GovCom parts: one choice per tab, previewable. */
function GovcomPartsPicker({ site }: { site: SiteLookApi }) {
  const value = site.draft.govcomParts;
  const set = (patch: Partial<GovcomParts>) => site.set("govcomParts", { ...value, ...patch });
  const preview = (tab: string, part: keyof GovcomParts, id: string) =>
    `/manage/committee?tab=${tab}&view=${part}:${id}`;
  return (
    <div className="space-y-4 rounded-xl border border-border p-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">GovCom parts</h3>
          <ResetButton site={site} area="govcom" label="GovCom parts" />
        </div>
        <p className="text-xs text-muted-foreground">
          Choose how each committee screen shows its records. Votes, attendance and decisions are
          still made with the same controls and checks.
        </p>
      </div>
      <Cards
        legend="Meeting steps"
        info={MEETING_STEP_INFO}
        value={value.meetingSteps}
        onChange={(v) => set({ meetingSteps: v })}
        Mock={PartMock}
        previewHref={(id) => preview("meetings", "meetingSteps", id)}
      />
      <Cards
        legend="Meeting attendance"
        info={ATTENDANCE_INFO}
        value={value.attendance}
        onChange={(v) => set({ attendance: v })}
        Mock={PartMock}
        previewHref={(id) => preview("meetings", "attendance", id)}
      />
      <Cards
        legend="Team"
        info={TEAM_INFO}
        value={value.team}
        onChange={(v) => set({ team: v })}
        Mock={PartMock}
        previewHref={(id) => preview("team", "team", id)}
      />
      <Cards
        legend="Execution"
        info={EXECUTION_INFO}
        value={value.execution}
        onChange={(v) => set({ execution: v })}
        Mock={PartMock}
        previewHref={(id) => preview("execution", "execution", id)}
      />
      <Cards
        legend="Targets"
        info={TARGET_INFO}
        value={value.targets}
        onChange={(v) => set({ targets: v })}
        Mock={PartMock}
        previewHref={(id) => preview("targets", "targets", id)}
      />
      <Cards
        legend="Meeting minutes"
        info={MINUTES_INFO}
        value={value.minutes}
        onChange={(v) => set({ minutes: v })}
        Mock={PartMock}
        previewHref={(id) => preview("meetings", "minutes", id)}
      />
      <label className="flex min-h-11 items-start gap-3 rounded-lg border border-border p-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={value.decisionQuarters}
          onChange={(e) => set({ decisionQuarters: e.target.checked })}
        />
        <span>
          <span className="font-medium">Decisions by quarter</span>
          <span className="block text-xs text-muted-foreground">
            Columns of the last four quarters&apos; decisions above the decision record.
          </span>
        </span>
      </label>
    </div>
  );
}

/** Settings › Appearance › Page layouts: technology page and GovCom (site-wide, saved with Save). */
export function PageLayoutPicker({ site }: { site: SiteLookApi }) {
  const firstItem = useRadarStore().items[0]?.id;
  return (
    <div className="space-y-6">
      <LayoutFileBar site={site} />
      <div className="flex justify-end">
        <ResetButton site={site} area="pages" label="technology page and GovCom layouts" />
      </div>
      <Cards
        legend="Technology page"
        info={TECH_PAGE_LAYOUT_INFO}
        value={site.draft.techPageLayout}
        onChange={(v) => site.set("techPageLayout", v)}
        Mock={TechMock}
        previewHref={(id) =>
          firstItem ? `/tech/${encodeURIComponent(firstItem)}?layout=${id}` : null
        }
      />
      <Cards
        legend="GovCom"
        info={GOVCOM_LAYOUT_INFO}
        value={site.draft.govcomLayout}
        onChange={(v) => site.set("govcomLayout", v)}
        Mock={GovMock}
        previewHref={(id) => `/manage/committee?layout=${id}`}
      />
      <GovcomPartsPicker site={site} />
      <ReportsViewsPicker site={site} />
      <RequestsLayoutPicker site={site} />
      <p className="text-xs text-muted-foreground">
        Layouts change only how pages are arranged. Content, actions and permissions stay the same.
        The quick details panel has its own styles in Technology details panel. Preview opens the
        page with that layout in a new tab without saving anything.
      </p>
    </div>
  );
}
