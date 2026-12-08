import { compile } from "@earendil-works/pi-schema";
import { describe, expect, it } from "vitest";
import { cronOf, isTimeZone, localToUtc, nextRunAt, parseCron, RoutineCreate, scheduleProblem } from "../src/index.ts";

const utc = (text: string) => Date.parse(text);

describe("cron expressions", () => {
  it("parse lists, ranges, and steps", () => {
    const parsed = parseCron("*/15 9-17 * * 1,3,5");
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.spec.minutes).toEqual([0, 15, 30, 45]);
    expect(parsed.spec.hours).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect([...parsed.spec.daysOfWeek]).toEqual([1, 3, 5]);
  });

  it("treat 7 as Sunday", () => {
    const parsed = parseCron("0 8 * * 7");
    if ("error" in parsed) throw new Error(parsed.error);
    expect([...parsed.spec.daysOfWeek]).toEqual([0]);
  });

  it("say what is wrong with a bad expression", () => {
    expect(parseCron("0 8 * *")).toEqual({ error: expect.stringContaining("five fields") });
    expect(parseCron("61 8 * * *")).toEqual({ error: expect.stringContaining("minute field") });
    expect(parseCron("0 5-2 * * *")).toEqual({ error: expect.stringContaining("hour field") });
    expect(parseCron("0 8 * * mon")).toEqual({ error: expect.stringContaining("day of week field") });
  });

  it("stand in for every repeating schedule", () => {
    expect(cronOf({ kind: "daily", time: "07:05" })).toBe("5 7 * * *");
    expect(cronOf({ kind: "weekdays", time: "18:30" })).toBe("30 18 * * 1-5");
    expect(cronOf({ kind: "weekly", time: "09:00", days: [5, 1] })).toBe("0 9 * * 1,5");
  });
});

describe("next run", () => {
  it("is the next matching minute in the routine's time zone", () => {
    const after = utc("2026-12-07T02:00:00Z");
    // 07:00 in Kolkata is 01:30 UTC, so today's has passed and tomorrow's is next.
    expect(nextRunAt({ kind: "daily", time: "07:00" }, "Asia/Kolkata", after)).toBe(utc("2026-12-08T01:30:00Z"));
  });

  it("skips the weekend for weekdays", () => {
    // Friday 2026-12-11 after 09:00 in London.
    const after = utc("2026-12-11T10:00:00Z");
    expect(nextRunAt({ kind: "weekdays", time: "09:00" }, "Europe/London", after)).toBe(utc("2026-12-14T09:00:00Z"));
  });

  it("follows daylight saving", () => {
    // New York is UTC-5 in winter and UTC-4 in summer.
    expect(nextRunAt({ kind: "daily", time: "08:00" }, "America/New_York", utc("2026-01-10T00:00:00Z"))).toBe(utc("2026-01-10T13:00:00Z"));
    expect(nextRunAt({ kind: "daily", time: "08:00" }, "America/New_York", utc("2026-07-10T00:00:00Z"))).toBe(utc("2026-07-10T12:00:00Z"));
  });

  it("moves a time skipped by the clocks going forward to after the change", () => {
    // On 2026-03-08 New York's clocks jump from 02:00 to 03:00, so 02:30 doesn't exist and runs at 03:30.
    expect(localToUtc({ year: 2026, month: 3, day: 8, hour: 2, minute: 30 }, "America/New_York")).toBe(utc("2026-03-08T07:30:00Z"));
  });

  it("runs a time that happens twice, when the clocks go back, at the first one", () => {
    // On 2026-11-01 New York's 01:30 happens at 05:30 and again at 06:30 UTC.
    expect(localToUtc({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }, "America/New_York")).toBe(utc("2026-11-01T05:30:00Z"));
  });

  it("handles both clock changes in a zone far ahead of UTC", () => {
    // On 2026-09-27 Auckland's clocks jump from 02:00 to 03:00, so 02:30 runs at 03:30, 14:30 UTC the day before.
    expect(localToUtc({ year: 2026, month: 9, day: 27, hour: 2, minute: 30 }, "Pacific/Auckland")).toBe(utc("2026-09-26T14:30:00Z"));
    // On 2026-04-05 Auckland's 02:30 happens at 13:30 and again at 14:30 UTC the day before.
    expect(localToUtc({ year: 2026, month: 4, day: 5, hour: 2, minute: 30 }, "Pacific/Auckland")).toBe(utc("2026-04-04T13:30:00Z"));
  });

  it("is the given time for once, and null once it has passed", () => {
    const schedule = { kind: "once", date: "2026-12-24", time: "18:00" } as const;
    expect(nextRunAt(schedule, "UTC", utc("2026-12-01T00:00:00Z"))).toBe(utc("2026-12-24T18:00:00Z"));
    expect(nextRunAt(schedule, "UTC", utc("2026-12-24T18:00:00Z"))).toBeNull();
  });

  it("runs a cron on a day matching either day field when both are set", () => {
    // The 1st of the month or any Monday: Monday 2026-12-07 comes before 2027-01-01.
    expect(nextRunAt({ kind: "cron", cron: "0 12 1 * 1" }, "UTC", utc("2026-12-02T00:00:00Z"))).toBe(utc("2026-12-07T12:00:00Z"));
  });

  it("is null for a cron that matches no day", () => {
    expect(nextRunAt({ kind: "cron", cron: "0 0 31 2 *" }, "UTC", utc("2026-01-01T00:00:00Z"))).toBeNull();
  });
});

describe("schedule checks", () => {
  it("report a bad cron and accept a good one", () => {
    expect(scheduleProblem({ kind: "cron", cron: "nope" })).toBeDefined();
    expect(scheduleProblem({ kind: "cron", cron: "0 * * * *" })).toBeUndefined();
  });

  it("refuse a time of day or a date that doesn't exist", () => {
    expect(scheduleProblem({ kind: "daily", time: "25:00" })).toBe("Times run from 00:00 to 23:59.");
    expect(scheduleProblem({ kind: "once", date: "2026-02-31", time: "07:00" })).toBe("That date isn't on the calendar.");
    expect(scheduleProblem({ kind: "once", date: "2028-02-29", time: "07:00" })).toBeUndefined();
  });

  it("know real time zones", () => {
    expect(isTimeZone("Asia/Kolkata")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
  });

  it("validate a new routine's body", () => {
    const check = compile(RoutineCreate);
    const routine = { botId: "b1", name: "Brief", prompt: "Summarise today", timeZone: "UTC", schedule: { kind: "weekly", time: "07:00", days: [1, 3] } };
    expect(check.check(routine)).toBe(true);
    expect(check.check({ ...routine, schedule: { kind: "weekly", time: "25:00", days: [1] } })).toBe(false);
    expect(check.check({ ...routine, schedule: { kind: "weekly", time: "07:00", days: [] } })).toBe(false);
  });
});
