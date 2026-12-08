import { cronOf, isTimeZone, nextRunAt, type Routine, type RoutineCreate, RoutineLimits, type RoutineSchedule, type RoutineUpdate, scheduleProblem, zonedParts } from "@botsman/protocol";
import { formatRoutineTime } from "./routines-view.ts";

export type Frequency = "daily" | "weekdays" | "weekly" | "once";

// The routine form's fields. With `cronOn`, the cron expression is what gets saved, whatever the frequency says.
export type RoutineDraft = {
  botId: string;
  name: string;
  prompt: string;
  frequency: Frequency;
  time: string;
  days: number[];
  date: string;
  cronOn: boolean;
  cron: string;
  alert: boolean;
  memory: boolean;
  timeZone: string;
};

export const FREQUENCIES: readonly { value: Frequency; label: string }[] = [
  { value: "daily", label: "Daily" },
  { value: "weekdays", label: "Weekdays" },
  { value: "weekly", label: "Weekly" },
  { value: "once", label: "Once" },
];

type Template = { id: string; name: string; prompt: string; schedule: RoutineSchedule; alert: boolean };

// Starting points for a new routine.
export const ROUTINE_TEMPLATES: readonly Template[] = [
  { id: "brief", name: "Morning briefing", prompt: "Summarise today: calendar, anything due, and notes other bots left.", schedule: { kind: "weekdays", time: "07:00" }, alert: true },
  { id: "inbox", name: "Inbox sweep", prompt: "List what is waiting on me and draft replies. Do not send anything.", schedule: { kind: "weekdays", time: "08:30" }, alert: false },
  { id: "deploy", name: "Deploy watch", prompt: "Check the latest deploy. If it failed, say what broke in one paragraph. If it is fine, reply with nothing.", schedule: { kind: "cron", cron: "0 * * * *" }, alert: true },
  { id: "week", name: "Weekly review", prompt: "What moved this week, what is still open, and one thing to drop.", schedule: { kind: "weekly", time: "18:00", days: [0] }, alert: true },
];

const DEFAULT_TIME = "09:00";

// A new routine's form: the alert on, memory off, and the device's time zone.
export function blankDraft(botId: string, timeZone: string, now: number): RoutineDraft {
  return { botId, name: "", prompt: "", frequency: "daily", time: DEFAULT_TIME, days: [1], date: localDate(now, timeZone), cronOn: false, cron: "", alert: true, memory: false, timeZone };
}

// A saved routine's form.
export function draftFromRoutine(routine: Routine, now: number): RoutineDraft {
  const blank = blankDraft(routine.botId, routine.timeZone, now);
  const base = { ...blank, name: routine.name, prompt: routine.prompt, alert: routine.alert, memory: routine.memory };
  return { ...base, ...scheduleFields(routine.schedule) };
}

// A template's name, prompt, schedule, and alert, on top of the form's bot and time zone.
export function applyTemplate(draft: RoutineDraft, templateId: string): RoutineDraft {
  const template = ROUTINE_TEMPLATES.find((candidate) => candidate.id === templateId);
  if (template === undefined) return draft;
  return { ...draft, name: template.name, prompt: template.prompt, alert: template.alert, cronOn: false, ...scheduleFields(template.schedule) };
}

// The form fields a schedule fills.
function scheduleFields(schedule: RoutineSchedule): Partial<RoutineDraft> {
  if (schedule.kind === "cron") return { cronOn: true, cron: schedule.cron };
  if (schedule.kind === "weekly") return { frequency: "weekly", time: schedule.time, days: [...schedule.days] };
  if (schedule.kind === "once") return { frequency: "once", time: schedule.time, date: schedule.date };
  return { frequency: schedule.kind, time: schedule.time };
}

// Turns a day on or off. The last day stays on, since a weekly routine needs one.
export function toggleDay(draft: RoutineDraft, day: number): RoutineDraft {
  if (!draft.days.includes(day)) return { ...draft, days: [...draft.days, day].sort((a, b) => a - b) };
  return draft.days.length === 1 ? draft : { ...draft, days: draft.days.filter((other) => other !== day) };
}

// Shows or hides the cron field. Showing it starts from the schedule the form already has.
export function toggleCron(draft: RoutineDraft): RoutineDraft {
  if (draft.cronOn) return { ...draft, cronOn: false };
  const schedule = draftSchedule(draft);
  const cron = schedule.kind === "once" || schedule.kind === "cron" ? `0 ${Number(draft.time.slice(0, 2)) || 9} * * *` : cronOf(schedule);
  return { ...draft, cronOn: true, cron: draft.cron.trim() === "" ? cron : draft.cron };
}

// The schedule the form saves.
export function draftSchedule(draft: RoutineDraft): RoutineSchedule {
  if (draft.cronOn) return { kind: "cron", cron: draft.cron.trim() };
  if (draft.frequency === "weekly") return { kind: "weekly", time: draft.time, days: draft.days };
  if (draft.frequency === "once") return { kind: "once", date: draft.date, time: draft.time };
  return { kind: draft.frequency, time: draft.time };
}

// What stops the form saving, or undefined when it can.
export function draftProblem(draft: RoutineDraft, now: number): string | undefined {
  if (draft.botId === "") return "Pick a bot.";
  if (draft.name.trim() === "") return "Give the routine a name.";
  if (draft.prompt.trim() === "") return "Write what the routine should do.";
  if (draft.name.trim().length > RoutineLimits.name || draft.prompt.trim().length > RoutineLimits.prompt) return "That's too long.";
  return scheduleIssue(draft, now);
}

// What is wrong with the form's schedule: a bad time, date, expression, or time zone, or one that never runs again.
function scheduleIssue(draft: RoutineDraft, now: number): string | undefined {
  const missing = missingField(draft);
  if (missing !== undefined) return missing;
  const schedule = draftSchedule(draft);
  const problem = scheduleProblem(schedule);
  if (problem !== undefined) return problem;
  if (!isTimeZone(draft.timeZone)) return "Write a time zone, such as Europe/London.";
  if (nextRunAt(schedule, draft.timeZone, now) !== null) return undefined;
  return schedule.kind === "once" ? "That time has already passed. Pick a later one." : "This expression never runs.";
}

// A schedule field the owner hasn't filled in yet.
function missingField(draft: RoutineDraft): string | undefined {
  if (draft.cronOn) return draft.cron.trim() === "" ? "Write a cron expression." : undefined;
  if (!/^\d\d:\d\d$/.test(draft.time)) return "Pick a time.";
  return draft.frequency === "once" && !/^\d{4}-\d\d-\d\d$/.test(draft.date) ? "Pick a date." : undefined;
}

// The line under the schedule: when the routine would run next on the routine's clock, or what is wrong.
export function schedulePreview(draft: RoutineDraft, now: number): string {
  const issue = scheduleIssue(draft, now);
  if (issue !== undefined) return issue;
  const next = nextRunAt(draftSchedule(draft), draft.timeZone, now)!;
  return `Next run ${formatRoutineTime(next, draft.timeZone)} (${draft.timeZone})`;
}

export function draftToCreate(draft: RoutineDraft): RoutineCreate {
  return { botId: draft.botId, ...draftToUpdate(draft) } as RoutineCreate;
}

export function draftToUpdate(draft: RoutineDraft): RoutineUpdate {
  return { name: draft.name.trim(), prompt: draft.prompt.trim(), schedule: draftSchedule(draft), timeZone: draft.timeZone, alert: draft.alert, memory: draft.memory };
}

// The device's time zone, which new routines start with. A runtime that can't say uses UTC.
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

// Today's date on a time zone's clock, as YYYY-MM-DD.
function localDate(now: number, timeZone: string): string {
  const { year, month, day } = zonedParts(now, timeZone);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
