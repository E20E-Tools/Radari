import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Copy, FileDown, Mail, Printer } from "lucide-react";
import { sendEmailToMe } from "@/lib/email-center.functions";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { aiConsistencyCheck, aiExecutiveBriefing } from "@/lib/ai-tools.functions";
import type { Briefing, ConsistencyIssue } from "@/lib/ai-tools";
import { useAuth } from "@/lib/auth";
import { FeatureGate } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { AiCard, BulletList } from "@/components/ai-tools/AiCard";
import { useAiTool } from "@/components/ai-tools/use-ai-tool";
import { TextFixesCard } from "@/components/ai-tools/WorkAiCards";
import { quarterRange } from "@/lib/ai-work";
import { serializeReport } from "@/lib/report-serialization";

const SEV: Record<ConsistencyIssue["severity"], string> = {
  high: "bg-destructive/10 text-destructive",
  medium: "bg-warning/15 text-[oklch(0.48_0.12_70)] dark:text-warning",
  low: "bg-muted text-muted-foreground",
};

/** Settings → AI tools: radar-wide checks and reports for admins. */
export default function AiToolsSection() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return (
    <FeatureGate feature="ai_insights">
      <div className="space-y-4">
        <ConsistencyCard />
        <TextFixesCard />
        <BriefingCard />
      </div>
    </FeatureGate>
  );
}

function ConsistencyCard() {
  const { tx } = useI18n();
  const tool = useAiTool<object, { issues: ConsistencyIssue[] }>(
    useServerFn(aiConsistencyCheck) as never,
  );
  const issues = tool.value?.issues ?? [];
  return (
    <AiCard
      title={tx("Radar consistency check")}
      description={tx(
        "Finds duplicates, alternatives that are on Hold, competing tools in Adopt, Hold items many teams still use and overdue reviews.",
      )}
      action={tx("Run check")}
      busy={tool.busy}
      error={tool.error}
      onRun={() => void tool.run({})}
    >
      {tool.value &&
        (issues.length === 0 ? (
          <p className="text-muted-foreground">{tx("No inconsistencies found.")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {issues.map((i, n) => (
              <li key={n} className="space-y-1 p-3">
                <p className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${SEV[i.severity]}`}
                  >
                    {i.severity === "high"
                      ? tx("High")
                      : i.severity === "medium"
                        ? tx("Medium")
                        : tx("Low")}
                  </span>
                  <span className="font-medium">{i.items.join(", ")}</span>
                </p>
                <p>{i.problem}</p>
                <p className="text-muted-foreground">
                  <span className="font-medium text-foreground">{tx("Suggestion:")}</span>{" "}
                  {i.suggestion}
                </p>
              </li>
            ))}
          </ul>
        ))}
    </AiCard>
  );
}

function briefingText(b: Briefing, title: string) {
  const sec = (h: string, xs: string[]) =>
    xs.length ? `\n${h}\n${xs.map((x) => `- ${x}`).join("\n")}\n` : "";
  return (
    `${title}\n\n${b.headline}\n` +
    sec("Highlights", b.highlights) +
    sec("Ring changes", b.changes) +
    sec("Committee decisions", b.decisions) +
    sec("Needs attention", b.risks) +
    sec("Recommended next steps", b.next)
  );
}

type Period = "30" | "90" | "365" | "q-current" | "q-previous";

/** The briefing as report tables, for Excel and for printing. */
function briefingTables(b: Briefing) {
  const rows = (
    [
      ["Highlights", b.highlights],
      ["Ring changes", b.changes],
      ["Committee decisions", b.decisions],
      ["Needs attention", b.risks],
      ["Recommended next steps", b.next],
    ] as [string, string[]][]
  ).flatMap(([h, xs]) => xs.map((x) => [h, x]));
  return [
    { name: "Briefing", headers: ["Section", "Point"], rows: [["Summary", b.headline], ...rows] },
  ];
}

function BriefingCard() {
  const { tx } = useI18n();
  const [period, setPeriod] = useState<Period>("90");
  const tool = useAiTool<{ days: 30 | 90 | 365; quarter?: "current" | "previous" }, Briefing>(
    useServerFn(aiExecutiveBriefing) as never,
  );
  const mailMe = useServerFn(sendEmailToMe);
  const b = tool.value;
  const quarter =
    period === "q-current" ? "current" : period === "q-previous" ? "previous" : undefined;
  const title = quarter
    ? tx("Technology Radar report — {q}", { q: quarterRange(new Date(), quarter).label })
    : tx("Technology Radar briefing — last {n} days", { n: period });
  const fileName = title
    .replace(/[^\w-]+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase();
  return (
    <AiCard
      title={tx("Executive briefing")}
      description={tx(
        "A short summary for leadership: ring changes, committee decisions, requests, risks and next steps.",
      )}
      action={tx("Write briefing")}
      busy={tool.busy}
      error={tool.error}
      onRun={() =>
        void tool.run(quarter ? { days: 90, quarter } : { days: Number(period) as 30 | 90 | 365 })
      }
    >
      <label className="flex items-center gap-2 text-sm">
        {tx("Period")}
        <select
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value as Period);
            tool.reset();
          }}
          className="h-9 rounded-lg border border-input bg-background px-2"
        >
          <option value="30">{tx("Last 30 days")}</option>
          <option value="90">{tx("Last 90 days")}</option>
          <option value="365">{tx("Last 12 months")}</option>
          <option value="q-current">
            {tx("This quarter ({q})", { q: quarterRange(new Date(), "current").label })}
          </option>
          <option value="q-previous">
            {tx("Last quarter ({q})", { q: quarterRange(new Date(), "previous").label })}
          </option>
        </select>
      </label>
      {b && (
        <article className="space-y-3 rounded-lg border border-border bg-card p-4">
          <h4 className="font-display text-lg font-semibold">{title}</h4>
          <p className="font-medium">{b.headline}</p>
          {(
            [
              [tx("Highlights"), b.highlights],
              [tx("Ring changes"), b.changes],
              [tx("Committee decisions"), b.decisions],
              [tx("Needs attention"), b.risks],
              [tx("Recommended next steps"), b.next],
            ] as [string, string[]][]
          )
            .filter(([, xs]) => xs.length)
            .map(([h, xs]) => (
              <div key={h}>
                <p className="mb-1 font-semibold">{h}</p>
                <BulletList items={xs} />
              </div>
            ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void navigator.clipboard
                .writeText(briefingText(b, title))
                .then(() => toast.success(tx("Briefing copied.")))
                .catch(() => toast.error(tx("Could not copy. Select the text instead.")));
            }}
          >
            <Copy className="size-4" /> {tx("Copy text")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                const r = await mailMe({ data: { subject: title, text: briefingText(b, title) } });
                if (r.ok) toast.success(tx("Sent to your own email address."));
                else
                  toast.error(
                    r.code === "not_configured"
                      ? tx("Email is not set up yet (Settings → Email).")
                      : tx("The email could not be sent."),
                  );
              } catch {
                toast.error(tx("The email could not be sent."));
              }
            }}
          >
            <Mail className="size-4" /> {tx("Email it to me")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                const { exportExcel } = await import("@/lib/report-export");
                await exportExcel(briefingTables(b), fileName);
              } catch {
                toast.error(tx("Could not create the Excel file."));
              }
            }}
          >
            <FileDown className="size-4" aria-hidden="true" /> {tx("Export to Excel")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const { content } = serializeReport(briefingTables(b), "html", title);
              const w = window.open("", "_blank");
              if (!w) {
                toast.error(tx("Allow pop-ups for this site to print or save as PDF."));
                return;
              }
              w.document.write(
                content.replace(
                  "<body>",
                  "<style>body{font:12px system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}</style><body>",
                ),
              );
              w.document.close();
              w.focus();
              w.print();
            }}
          >
            <Printer className="size-4" aria-hidden="true" /> {tx("Print or save as PDF")}
          </Button>
        </article>
      )}
    </AiCard>
  );
}
