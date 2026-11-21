import type { Category, RadarItem } from "./radar-types";
import type { TechnologyRequest } from "./technology-requests";
import {
  changesReport,
  gapsReport,
  requestsReport,
  reviewReport,
  summaryReport,
} from "./ready-reports";

/** Plain-text monthly summary for administrators, built from the ready reports' headlines. */
export function monthlyReportText(
  items: RadarItem[],
  categories: Category[],
  requests: TechnologyRequest[],
  month: string,
  today = new Date(),
): { subject: string; text: string } {
  const parts = [
    summaryReport(items, categories),
    changesReport(items, 31, today),
    reviewReport(items, today),
    gapsReport(items),
    requestsReport(requests),
  ];
  const text = [
    `Technology Radar — monthly summary for ${month}`,
    "",
    ...parts.map((p) => `• ${p.title}: ${p.headline}`),
    "",
    "Open Settings → Reports on the Technology Radar for the full tables.",
  ].join("\n");
  return { subject: `Technology Radar: monthly summary (${month})`, text };
}
