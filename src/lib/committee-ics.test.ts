import { describe, expect, it } from "vitest";
import {
  buildMeetingIcs,
  foldLine,
  icsEscape,
  icsFileName,
  meetingMinutes,
  riyadhLocal,
} from "./committee-ics";

const meeting = {
  id: "11111111-2222-4333-8444-555555555555",
  title: "Q4 review; tools, data",
  meetsAt: "2026-12-01T07:00:00.000Z",
  location: "Board room, HQ",
  url: "https://radar.example.com/committee-pack/11111111-2222-4333-8444-555555555555",
  agenda: ["Kafka", "Zig"],
  minutesPerItem: 20,
};

describe("meeting calendar invite", () => {
  it("uses Asia/Riyadh local time and an end time from minutes per item", () => {
    const ics = buildMeetingIcs(meeting, new Date("2026-11-14T00:00:00Z"));
    expect(ics).toContain("TZID:Asia/Riyadh");
    expect(ics).toContain("DTSTART;TZID=Asia/Riyadh:20261201T100000");
    expect(ics).toContain("DTEND;TZID=Asia/Riyadh:20261201T104000");
    expect(ics).toContain("DTSTAMP:20261114T000000Z");
    expect(ics).toContain("UID:committee-11111111-2222-4333-8444-555555555555@technology-radar");
  });
  it("escapes the title and location and links the agenda", () => {
    const ics = buildMeetingIcs(meeting).replace(/\r\n /g, "");
    expect(ics).toContain("SUMMARY:Q4 review\\; tools\\, data");
    expect(ics).toContain("LOCATION:Board room\\, HQ");
    expect(ics).toContain(
      "DESCRIPTION:1. Kafka\\n2. Zig\\n\\nhttps://radar.example.com/committee-pack/",
    );
    expect(ics).toContain(`URL:${meeting.url}`);
  });
  it("uses CRLF line endings and folds long Arabic lines at 75 octets without splitting characters", () => {
    const ics = buildMeetingIcs({ ...meeting, title: "مراجعة اللجنة ".repeat(10) });
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n /g, "")).toContain(`SUMMARY:${"مراجعة اللجنة ".repeat(10)}`);
  });
  it("helpers", () => {
    expect(meetingMinutes(0, 10)).toBe(30);
    expect(meetingMinutes(100, 10)).toBe(480);
    expect(riyadhLocal("2026-12-31T22:30:00Z")).toBe("20270101T013000");
    expect(icsEscape("a\\b\nc")).toBe("a\\\\b\\nc");
    expect(foldLine("x".repeat(80)).split("\r\n ")).toHaveLength(2);
    expect(icsFileName("Q4 review / 2026")).toBe("Q4-review-2026.ics");
    expect(icsFileName("مراجعة")).toBe("مراجعة.ics");
  });
  it("rejects an invalid date", () => {
    expect(() => buildMeetingIcs({ ...meeting, meetsAt: "nope" })).toThrow("invalid_meeting_date");
  });
});
