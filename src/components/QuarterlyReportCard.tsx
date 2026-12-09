import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SettingRow, SettingsCard, settingsInput } from "@/components/manage/settings-ui";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { aiExecutiveBriefing } from "@/lib/ai-tools.functions";
import {
  getQuarterlyReport,
  getQuarterlyReportSchedule,
  saveQuarterlyReportSchedule,
} from "@/lib/quarterly-report.functions";
import { recentQuarters } from "@/lib/gov";
import {
  reportFileName,
  reportPeriod,
  reportQuarters,
  type QuarterlyReport,
} from "@/lib/quarterly-report";
import type { Briefing } from "@/lib/ai-tools";

/** The executive briefing only knows "this quarter" and "last quarter". */
function briefingQuarter(period: string): "current" | "previous" | null {
  const [current, previous] = recentQuarters(2);
  return period === current ? "current" : period === previous ? "previous" : null;
}

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Quarterly management report: pick a quarter, download a PDF (radar picture, ring movements, new
 * and retired technologies, committee decisions, overdue reviews, top risks). The AI briefing is an
 * optional, clearly labelled extra. The PDF code loads only when a report is made.
 */
export function QuarterlyReportCard({ showSchedule = false }: { showSchedule?: boolean }) {
  const { isAdmin } = useAuth();
  const quarters = reportQuarters();
  const [period, setPeriod] = useState(quarters[1] ?? quarters[0]!);
  const [withAi, setWithAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<QuarterlyReport | null>(null);
  const load = useServerFn(getQuarterlyReport);
  const brief = useServerFn(aiExecutiveBriefing);
  const aiAllowed = useFeature("ai_insights").allowed && isAdmin;
  const aiQuarter = briefingQuarter(period);

  const create = async () => {
    setBusy(true);
    setDone(null);
    try {
      const [report, pdfLib] = await Promise.all([
        load({ data: { period } }),
        import("@/lib/quarterly-report-pdf"),
      ]);
      let briefing: Briefing | null = null;
      if (withAi && aiAllowed && aiQuarter) {
        try {
          const r = await brief({
            data: { requestId: `ai-${crypto.randomUUID()}`, days: 90, quarter: aiQuarter },
          });
          if (r.ok) briefing = r.value;
          else toast.warning(`The AI briefing was left out: ${r.error}`);
        } catch {
          toast.warning("The AI briefing was left out: the AI service could not be reached.");
        }
      }
      download(pdfLib.renderQuarterlyReportPdf(report, { briefing }), reportFileName(report));
      setDone(report);
    } catch (e) {
      toast.error(
        e instanceof Error &&
          /permission_denied|invalid_period|^Cannot generate report:|^Cannot reconstruct the quarter:/.test(
            e.message,
          )
          ? e.message.replace(/^\w+:\s*/, "")
          : "The report could not be created. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SettingsCard
        title="Quarterly management report"
        description="A PDF for leadership: the radar, ring movements, new and retired technologies, committee decisions, overdue reviews and top risks for one quarter."
      >
        <SettingRow label="Quarter" htmlFor="qr-quarter">
          <select
            id="qr-quarter"
            className={settingsInput}
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value);
              setDone(null);
            }}
          >
            {quarters.map((q, i) => {
              const p = reportPeriod(q);
              return (
                <option key={q} value={q}>
                  {p.label}
                  {i === 0 ? " (so far)" : ""}
                </option>
              );
            })}
          </select>
        </SettingRow>
        {aiAllowed && (
          <SettingRow
            label="AI executive briefing"
            hint={
              aiQuarter
                ? "Adds a separate section written by AI, labelled as AI-generated. It uses your AI allowance."
                : "Available for this quarter and last quarter only."
            }
            htmlFor="qr-ai"
          >
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input
                id="qr-ai"
                type="checkbox"
                className="size-4"
                checked={withAi && !!aiQuarter}
                disabled={!aiQuarter}
                onChange={(e) => setWithAi(e.target.checked)}
              />
              Include the AI-generated briefing
            </label>
          </SettingRow>
        )}
        <SettingRow label="Report" wide>
          <div className="space-y-2">
            <Button onClick={() => void create()} disabled={busy}>
              <FileDown className="size-4" aria-hidden="true" />
              {busy ? "Creating the PDF…" : "Download PDF"}
            </Button>
            <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
              {done
                ? `${done.label}: ${done.movements.length} ring movements, ${done.added.length} new, ${done.retired.length} retired, ${done.decisions.length} decisions, ${done.overdue.length} overdue reviews.`
                : ""}
            </p>
          </div>
        </SettingRow>
      </SettingsCard>
      {showSchedule && isAdmin && <ScheduleCard />}
    </div>
  );
}

/** Admin-chosen recipients for the quarterly email; the switch starts (and stays) off by default. */
function ScheduleCard() {
  const qc = useQueryClient();
  const read = useServerFn(getQuarterlyReportSchedule);
  const save = useServerFn(saveQuarterlyReportSchedule);
  const q = useQuery({ queryKey: ["quarterly-report-schedule"], queryFn: () => read() });
  const [enabled, setEnabled] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!q.data) return;
    setEnabled(q.data.enabled);
    setText(q.data.recipients.join("\n"));
  }, [q.data]);
  const s = q.data;
  const recipients = text
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const submit = async () => {
    setSaving(true);
    try {
      const next = await save({ data: { enabled, recipients } });
      qc.setQueryData(["quarterly-report-schedule"], next);
      toast.success(next.enabled ? "Schedule saved and switched on." : "Schedule saved (off).");
    } catch (e) {
      toast.error(
        e instanceof Error && e.message ? e.message.replace(/^\w+:\s*/, "") : "Could not save.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <SettingsCard
      title="Quarterly report email"
      description="Optionally email the PDF for the quarter that just ended to people you choose. Off by default; it also needs email set up and a schedule calling the quarterly-report job. Recipients that are test accounts or .invalid addresses are always skipped."
    >
      {!s ? (
        <p className="text-sm text-muted-foreground">
          {q.isError ? "The schedule could not be loaded." : "Loading…"}
        </p>
      ) : !s.installed ? (
        <p className="text-sm text-muted-foreground">
          The schedule is awaiting database approval. Until then nothing is sent and it cannot be
          switched on; the PDF can still be downloaded above.
        </p>
      ) : (
        <>
          <SettingRow label="Send each quarter" htmlFor="qr-schedule-on">
            <Switch id="qr-schedule-on" checked={enabled} onCheckedChange={setEnabled} />
          </SettingRow>
          <SettingRow
            label="Recipients"
            hint="One email address per line, at most 25."
            htmlFor="qr-recipients"
          >
            <textarea
              id="qr-recipients"
              className={`${settingsInput} min-h-24`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </SettingRow>
          <SettingRow label="Save" wide>
            <Button
              variant="outline"
              onClick={() => void submit()}
              disabled={saving || (enabled && !recipients.length)}
            >
              {saving ? "Saving…" : "Save schedule"}
            </Button>
          </SettingRow>
        </>
      )}
    </SettingsCard>
  );
}
