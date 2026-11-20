/** Calendar invite (.ics, RFC 5545) for a committee meeting, in Asia/Riyadh time (UTC+3, no daylight saving). */

export interface IcsMeeting {
  id: string;
  title: string;
  meetsAt: string;
  location: string;
  /** Absolute link to the meeting's agenda (pre-read pack). */
  url: string;
  agenda: string[];
  minutesPerItem: number;
}

const RIYADH_OFFSET_MS = 3 * 3_600_000;
const pad = (n: number) => String(n).padStart(2, "0");
const stamp = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
/** Local Riyadh wall-clock time as an iCalendar DATE-TIME (no Z). */
export const riyadhLocal = (iso: string) =>
  stamp(new Date(new Date(iso).getTime() + RIYADH_OFFSET_MS));

/** Escapes TEXT values: backslash, semicolon, comma and line breaks. */
export const icsEscape = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Folds a content line at 75 octets (UTF-8), never splitting a character; continuation lines start with a space. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length ? 74 : 75;
    if (bytes + n > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Meeting length: minutes per item × items, at least 30 minutes and at most 8 hours. */
export const meetingMinutes = (items: number, perItem: number) =>
  Math.min(480, Math.max(30, Math.max(0, items) * Math.max(1, perItem)));

export function buildMeetingIcs(m: IcsMeeting, now: Date = new Date()): string {
  const start = new Date(m.meetsAt);
  if (Number.isNaN(start.getTime())) throw new Error("invalid_meeting_date");
  const end = new Date(
    start.getTime() + meetingMinutes(m.agenda.length, m.minutesPerItem) * 60_000,
  );
  const description = [
    ...m.agenda.map((t, i) => `${i + 1}. ${t}`),
    ...(m.agenda.length ? [""] : []),
    m.url,
  ].join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Technology Radar//Governance committee//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VTIMEZONE",
    "TZID:Asia/Riyadh",
    "BEGIN:STANDARD",
    "DTSTART:19700101T000000",
    "TZOFFSETFROM:+0300",
    "TZOFFSETTO:+0300",
    "TZNAME:AST",
    "END:STANDARD",
    "END:VTIMEZONE",
    "BEGIN:VEVENT",
    `UID:committee-${m.id}@technology-radar`,
    `DTSTAMP:${stamp(now)}Z`,
    `DTSTART;TZID=Asia/Riyadh:${riyadhLocal(start.toISOString())}`,
    `DTEND;TZID=Asia/Riyadh:${riyadhLocal(end.toISOString())}`,
    `SUMMARY:${icsEscape(m.title)}`,
    ...(m.location.trim() ? [`LOCATION:${icsEscape(m.location.trim())}`] : []),
    `DESCRIPTION:${icsEscape(description)}`,
    `URL:${m.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/** Safe file name for the invite. */
export const icsFileName = (title: string) =>
  `${(title.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "meeting").slice(0, 60)}.ics`;
