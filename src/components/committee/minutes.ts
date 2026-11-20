import { buildMomDocument, type MeetingDetail } from "@/lib/committee";
import type { ReportTable } from "@/lib/report-data";

/** Minutes as spreadsheet tables (cells pass through the shared formula-safe exporter). */
export function minutesTables(d: MeetingDetail, siteName: string): ReportTable[] {
  const doc = buildMomDocument(d, siteName);
  return [
    {
      name: "Meeting",
      headers: ["Field", "Value"],
      rows: [
        ["Title", doc.title],
        ["Date", doc.date],
        ["Location", doc.location],
        ["Period", doc.period],
        ["Status", doc.draft ? "Draft" : "Finalized"],
        ["Present", doc.present.join("; ")],
        ["Absent", doc.absent.join("; ")],
        ["Summary", doc.summary],
      ],
    },
    {
      name: "Decisions",
      headers: ["Technology", "Decision", "Radar change", "Reason and vote", "Applied"],
      rows: doc.decisions.map((x) => [x.technology, x.decision, x.rings, x.rationale, x.applied]),
    },
    {
      name: "Follow-ups",
      headers: ["Follow-up", "Owner", "Due date", "Status"],
      rows: doc.actions.map((a) => [a.action, a.owner, a.due, a.status]),
    },
  ];
}

export const minutesFileName = (d: MeetingDetail) =>
  `Minutes-${d.meeting.periodLabel || d.meeting.title || d.meeting.id.slice(0, 8)}`
    .replace(/[^\w.-]+/g, "-")
    .slice(0, 80);

/** Downloads the minutes PDF (libraries load on demand in the browser). */
export async function downloadMinutesPdf(d: MeetingDetail, siteName: string, logo?: string | null) {
  const { renderMomPdf } = await import("@/lib/committee-pdf");
  const pdf = await renderMomPdf(buildMomDocument(d, siteName), logo);
  pdf.save(`${minutesFileName(d)}.pdf`);
}
