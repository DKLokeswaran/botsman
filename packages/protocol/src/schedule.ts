import { DATE_PATTERN, type RoutineSchedule, TIME_OF_DAY_PATTERN } from "./routines.ts";

// A parsed five-field cron expression: the allowed values of each field, and whether the day fields were restricted.
export type CronSpec = {
  minutes: number[];
  hours: number[];
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  // Standard cron runs on a day that matches either day field when both are restricted.
  anyDay: { month: boolean; week: boolean };
};

type FieldRange = { name: string; min: number; max: number };

const FIELDS: readonly FieldRange[] = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  // 7 is Sunday too, as in most crons.
  { name: "day of week", min: 0, max: 7 },
];

// How far ahead a schedule is searched for its next time. A cron that matches no day in this time never runs.
const SEARCH_DAYS = 5 * 366;
const DAY_MS = 86_400_000;

// Parses a cron expression such as `30 7 * * 1-5`, or says what is wrong with it.
export function parseCron(text: string): { spec: CronSpec } | { error: string } {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 5) return { error: "A cron expression has five fields: minute, hour, day of month, month, and day of week." };
  const values: number[][] = [];
  for (const [index, field] of FIELDS.entries()) {
    const parsed = parseField(parts[index]!, field);
    if ("error" in parsed) return parsed;
    values.push(parsed.values);
  }
  const [minutes, hours, daysOfMonth, months, daysOfWeek] = values as [number[], number[], number[], number[], number[]];
  const week = new Set(daysOfWeek.map((day) => day % 7));
  return { spec: { minutes, hours, daysOfMonth: new Set(daysOfMonth), months: new Set(months), daysOfWeek: week, anyDay: { month: parts[2] === "*", week: parts[4] === "*" } } };
}

// Where a range stops: the field's end for `*` or a stepped number such as `5/15`, else its own end or its start.
function rangeEnd(match: RegExpExecArray, from: number, field: FieldRange): number {
  if (match[1] === "*") return field.max;
  if (match[3] !== undefined) return Number(match[3]);
  return match[4] === undefined ? from : field.max;
}

// One field: `*`, a number, a range `a-b`, any of these with a step `/n`, or a comma list of them.
function parseField(text: string, field: FieldRange): { values: number[] } | { error: string } {
  const values = new Set<number>();
  for (const item of text.split(",")) {
    const range = parseRange(item, field);
    if (range === undefined) return { error: `The ${field.name} field "${text}" isn't valid. Use numbers from ${field.min} to ${field.max}, *, ranges like 1-5, and steps like */15.` };
    for (let value = range.from; value <= range.to; value += range.step) values.add(value);
  }
  return { values: [...values].sort((a, b) => a - b) };
}

function parseRange(item: string, field: FieldRange): { from: number; to: number; step: number } | undefined {
  const match = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(item);
  if (match === null) return undefined;
  const from = match[1] === "*" ? field.min : Number(match[2]);
  const to = rangeEnd(match, from, field);
  const step = match[4] === undefined ? 1 : Number(match[4]);
  const valid = from >= field.min && to <= field.max && from <= to && step >= 1;
  return valid ? { from, to, step } : undefined;
}

// What is wrong with a schedule, or undefined when it can run.
export function scheduleProblem(schedule: RoutineSchedule): string | undefined {
  if (schedule.kind === "cron") {
    const parsed = parseCron(schedule.cron);
    return "error" in parsed ? parsed.error : undefined;
  }
  if (!new RegExp(TIME_OF_DAY_PATTERN).test(schedule.time)) return "Times run from 00:00 to 23:59.";
  if (schedule.kind === "weekly" && schedule.days.length === 0) return "Pick at least one day.";
  if (schedule.kind === "once" && !isRealDate(schedule.date)) return "That date isn't on the calendar.";
  return undefined;
}

// Whether a YYYY-MM-DD date is on the calendar, so 2026-02-31 isn't.
function isRealDate(date: string): boolean {
  if (!new RegExp(DATE_PATTERN).test(date)) return false;
  const { year, month, day } = calendarDay(date);
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

// Whether a name is a time zone this runtime knows, such as `Asia/Kolkata`.
export function isTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

// The first time after `after` that a schedule runs, in milliseconds, or null when it never runs again.
export function nextRunAt(schedule: RoutineSchedule, timeZone: string, after: number): number | null {
  if (schedule.kind === "once") {
    const at = localToUtc(dateParts(schedule.date, schedule.time), timeZone);
    return at > after ? at : null;
  }
  const parsed = parseCron(cronOf(schedule));
  return "error" in parsed ? null : nextCronTime(parsed.spec, timeZone, after);
}

// Every repeating schedule as a cron expression, so one search serves them all.
export function cronOf(schedule: Exclude<RoutineSchedule, { kind: "once" }>): string {
  if (schedule.kind === "cron") return schedule.cron;
  const [hour, minute] = schedule.time.split(":").map(Number);
  const days = schedule.kind === "daily" ? "*" : schedule.kind === "weekdays" ? "1-5" : [...schedule.days].sort((a, b) => a - b).join(",");
  return `${minute} ${hour} * * ${days}`;
}

type LocalTime = { year: number; month: number; day: number; hour: number; minute: number };

// Walks forward one local day at a time from the day `after` falls on, and returns the first matching minute after it.
function nextCronTime(spec: CronSpec, timeZone: string, after: number): number | null {
  const start = zonedParts(after, timeZone);
  const day = new Date(Date.UTC(start.year, start.month - 1, start.day, 12));
  for (let count = 0; count <= SEARCH_DAYS; count++, day.setTime(day.getTime() + DAY_MS)) {
    if (!dayMatches(spec, day)) continue;
    const found = firstTimeOnDay(spec, timeZone, day, after);
    if (found !== null) return found;
  }
  return null;
}

function dayMatches(spec: CronSpec, day: Date): boolean {
  if (!spec.months.has(day.getUTCMonth() + 1)) return false;
  const inMonth = spec.daysOfMonth.has(day.getUTCDate());
  const inWeek = spec.daysOfWeek.has(day.getUTCDay());
  if (spec.anyDay.month || spec.anyDay.week) return inMonth && inWeek;
  return inMonth || inWeek;
}

function firstTimeOnDay(spec: CronSpec, timeZone: string, day: Date, after: number): number | null {
  for (const hour of spec.hours) {
    for (const minute of spec.minutes) {
      const at = localToUtc({ year: day.getUTCFullYear(), month: day.getUTCMonth() + 1, day: day.getUTCDate(), hour, minute }, timeZone);
      if (at > after) return at;
    }
  }
  return null;
}

// A YYYY-MM-DD date's year, month, and day of month.
function calendarDay(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return { year, month, day };
}

function dateParts(date: string, time: string): LocalTime {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  return { ...calendarDay(date), hour, minute };
}

// The instant a local time names in a time zone. A time that happens twice, when clocks go back, is the first one. A
// time skipped when clocks go forward moves forward by the change.
export function localToUtc(local: LocalTime, timeZone: string): number {
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  // The zone's offset a day either side of the local time read as UTC brackets the real instant in any zone, whose
  // offset is at most 14 hours, so it covers any one clock change that day.
  const candidates = [asUtc - offsetAt(asUtc - DAY_MS, timeZone), asUtc - offsetAt(asUtc + DAY_MS, timeZone)];
  const exact = candidates.filter((instant) => sameLocalTime(zonedParts(instant, timeZone), local));
  return exact.length > 0 ? Math.min(...exact) : Math.max(...candidates);
}

function sameLocalTime(a: LocalTime, b: LocalTime): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute;
}

// How far a time zone's clock is ahead of UTC at an instant, in milliseconds.
function offsetAt(instant: number, timeZone: string): number {
  const local = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
  return asUtc - (instant - (instant % 60_000));
}

const formatters = new Map<string, Intl.DateTimeFormat>();

// The local date and time of an instant in a time zone.
export function zonedParts(instant: number, timeZone: string): LocalTime {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    formatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(instant).map((part) => [part.type, part.value]));
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute) };
}
