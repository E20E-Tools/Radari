import { describe, expect, test } from "bun:test";
import { groupHolidays } from "./public-holidays";
import {
  addWorkingDays,
  holidaySet,
  parseHolidays,
  parseSla,
  riyadhDay,
  slaState,
  workingDaysLeft,
} from "./request-sla";
import { firstWorkingDay } from "./evaluation-reminder";

const eid = [
  { day: "2027-03-10", name: "Eid al-Fitr" },
  { day: "2027-03-09", name: "Eid al-Fitr" },
  { day: "2027-03-11", name: "Eid al-Fitr" },
  { day: "2027-03-12", name: "Eid al-Fitr" },
];

describe("public holidays", () => {
  test("parseHolidays keeps valid, unique, sorted entries", () => {
    expect(
      parseHolidays([
        { day: "2027-09-23", name: " National Day " },
        { day: "2027-02-22", name: "Founding Day" },
        { day: "2027-02-22", name: "Founding Day" },
        { day: "2027-13-40", name: "Bad" },
        { day: "2027-01-01", name: "" },
        "x",
        null,
      ]),
    ).toEqual([
      { day: "2027-02-22", name: "Founding Day" },
      { day: "2027-09-23", name: "National Day" },
    ]);
    expect(parseHolidays(undefined)).toEqual([]);
  });

  test("parseSla carries the holiday list", () => {
    const s = parseSla({ submitted: 5, inReview: 10, committee: 10, dueSoon: 2, holidays: eid });
    expect(s?.holidays?.map((h) => h.day)).toEqual([
      "2027-03-09",
      "2027-03-10",
      "2027-03-11",
      "2027-03-12",
    ]);
  });

  test("consecutive days with one name form one group", () => {
    const g = groupHolidays([...eid, { day: "2027-09-23", name: "National Day" }]);
    expect(g.map((x) => [x.name, x.days.length])).toEqual([
      ["Eid al-Fitr", 4],
      ["National Day", 1],
    ]);
  });

  test("working days skip holidays as well as Friday and Saturday", () => {
    const off = holidaySet(eid);
    // Monday 8 March 2027, 09:00 Riyadh. Without holidays: Tue 9 is day 1.
    const start = "2027-03-08T06:00:00Z";
    expect(riyadhDay(addWorkingDays(start, 1).getTime())).toBe(
      riyadhDay(Date.parse("2027-03-09T12:00:00Z")),
    );
    // Tue–Fri are Eid, Sat is the weekend: the next working day is Sunday 14 March.
    expect(riyadhDay(addWorkingDays(start, 1, off).getTime())).toBe(
      riyadhDay(Date.parse("2027-03-14T12:00:00Z")),
    );
    expect(workingDaysLeft(Date.parse(start), Date.parse("2027-03-15T12:00:00Z"), off)).toBe(2);
    expect(workingDaysLeft(Date.parse(start), Date.parse("2027-03-15T12:00:00Z"))).toBe(5);
  });

  test("stage targets use the holiday list from the settings", () => {
    const r = {
      status: "pending",
      created_at: "2027-03-08T06:00:00Z",
      updated_at: "2027-03-08T06:00:00Z",
      conversation: [],
      published_at: null,
      decided_at: null,
      committee_outcome: null,
    } as unknown as Parameters<typeof slaState>[0];
    const base = { submitted: 1, inReview: 10, committee: 10, dueSoon: 0 };
    const plain = slaState(r, base, Date.parse("2027-03-08T07:00:00Z"));
    const withEid = slaState(r, { ...base, holidays: eid }, Date.parse("2027-03-08T07:00:00Z"));
    expect(withEid.stageDue!.getTime()).toBeGreaterThan(plain.stageDue!.getTime());
  });

  test("first working day skips holidays at the start of a month", () => {
    // 1 Sep 2027 is a Wednesday.
    expect(firstWorkingDay("2027-09")).toBe("2027-09-01");
    expect(firstWorkingDay("2027-09", ["2027-09-01", "2027-09-02"])).toBe("2027-09-05");
  });
});

describe("frozen stage dates", () => {
  test("stored dates for the current stage win over computed ones", () => {
    const r = {
      status: "pending",
      created_at: "2027-03-08T06:00:00Z",
      updated_at: "2027-03-08T06:00:00Z",
      conversation: [],
      published_at: null,
      decided_at: null,
      committee_outcome: null,
      sla_stage: "submitted",
      sla_entered_at: "2027-03-08T06:00:00Z",
      sla_due_at: "2027-03-20T20:59:59.999Z",
      sla_decision_due_at: "2027-04-01T20:59:59.999Z",
    } as unknown as Parameters<typeof slaState>[0];
    const base = { submitted: 1, inReview: 10, committee: 10, dueSoon: 0 };
    const s = slaState(r, { ...base, holidays: [] }, Date.parse("2027-03-08T07:00:00Z"));
    expect(s.stageDue!.toISOString()).toBe("2027-03-20T20:59:59.999Z");
    expect(s.decisionDue!.toISOString()).toBe("2027-04-01T20:59:59.999Z");
    // A different stored stage (reviewer moved it without a row update) falls back to computing.
    const moved = { ...r, sla_stage: "committee" } as typeof r;
    expect(
      slaState(moved, base, Date.parse("2027-03-08T07:00:00Z")).stageDue!.toISOString(),
    ).not.toBe("2027-03-20T20:59:59.999Z");
  });
});

import { holidayCoverage, holidaysToCsv, holidaysWithin, parseHolidayCsv } from "./public-holidays";

describe("calendar helpers", () => {
  test("coverage warns when the list ends within the horizon", () => {
    expect(holidayCoverage([], "2026-11-23")).toEqual({ lastDay: null, short: true });
    expect(holidayCoverage(eid, "2026-09-01").short).toBe(false);
    expect(holidayCoverage(eid, "2027-01-01")).toEqual({ lastDay: "2027-03-12", short: true });
  });

  test("CSV round trip with quotes, header, BOM and bad lines", () => {
    const csv = holidaysToCsv([
      { day: "2027-02-22", name: "Founding Day" },
      { day: "2027-03-09", name: 'Eid, "al-Fitr"' },
      { day: "2027-09-23", name: "=SUM(A1)" },
    ]);
    expect(csv).toBe(
      'date,name\n2027-02-22,Founding Day\n2027-03-09,"Eid, ""al-Fitr"""\n2027-09-23,\'=SUM(A1)\n',
    );
    expect(parseHolidayCsv("﻿" + csv).rows).toEqual([
      { day: "2027-02-22", name: "Founding Day" },
      { day: "2027-03-09", name: 'Eid, "al-Fitr"' },
      { day: "2027-09-23", name: "=SUM(A1)" },
    ]);
    const bad = parseHolidayCsv(
      "date,name\n2027-02-30,Nope\n\nnot a row\n2027-05-15, Eid al-Adha \n2027-05-16,",
    );
    expect(bad.rows).toEqual([{ day: "2027-05-15", name: "Eid al-Adha" }]);
    expect(bad.invalid).toEqual([2, 4, 6]);
  });

  test("holidays inside a stage window, weekends left out", () => {
    const g = holidaysWithin(
      [...eid, { day: "2027-03-13", name: "Saturday holiday" }],
      "2027-03-08T06:00:00Z",
      "2027-03-15T20:59:59Z",
    );
    expect(g.map((x) => [x.name, x.days.length])).toEqual([["Eid al-Fitr", 3]]);
  });
});
