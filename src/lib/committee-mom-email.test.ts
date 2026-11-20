import { describe, expect, test } from "bun:test";
import { buildMomDocument, type MeetingDetail } from "./committee";
import { momPdfBase64 } from "./committee-pdf";

const detail = {
  meeting: {
    id: "00000000-0000-0000-0000-000000000001",
    title: "Q4 review",
    periodLabel: "Q4",
    status: "finalized",
    meetsAt: "2026-11-01T10:00:00Z",
    location: "Room 1",
    summary: "Done",
    finalizedAt: null,
  },
  attendance: [],
  agenda: [],
  actions: [],
  members: [],
} as unknown as MeetingDetail;

describe("committee minutes email", () => {
  test("server can build the minutes PDF from stored meeting data without a browser", async () => {
    const b64 = await momPdfBase64(buildMomDocument(detail, "Tech Radar"));
    expect(atob(b64.slice(0, 8)).startsWith("%PDF")).toBe(true);
  });
});
