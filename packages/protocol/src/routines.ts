import { arr, bool, int, lit, nullable, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-schema";
import { Usage } from "./chat.ts";

// The most characters each routine field may have.
export const RoutineLimits = { name: 80, prompt: 8000, cron: 120, timeZone: 64 } as const;

// How many runs a routine's history keeps.
export const ROUTINE_HISTORY_LIMIT = 100;

// A run that would start more than this late counts as missed, as when the server was down at its time.
export const ROUTINE_LATE_LIMIT_MS = 5 * 60_000;

// A time of day as HH:MM, a date as YYYY-MM-DD.
export const TIME_OF_DAY_PATTERN = "^([01][0-9]|2[0-3]):[0-5][0-9]$";
export const DATE_PATTERN = "^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$";

const TimeOfDay = str({ pattern: TIME_OF_DAY_PATTERN });
const Weekday = int({ minimum: 0, maximum: 6 });

// When a routine runs, in the routine's own time zone. Weekdays count from Sunday, 0.
export const RoutineSchedule = union([
  obj({ kind: lit("daily"), time: TimeOfDay }),
  obj({ kind: lit("weekdays"), time: TimeOfDay }),
  obj({ kind: lit("weekly"), time: TimeOfDay, days: arr(Weekday, { minItems: 1, maxItems: 7, uniqueItems: true }) }),
  obj({ kind: lit("once"), date: str({ pattern: DATE_PATTERN }), time: TimeOfDay }),
  obj({ kind: lit("cron"), cron: str({ minLength: 1, maxLength: RoutineLimits.cron }) }),
]);
export type RoutineSchedule =
  | { kind: "daily"; time: string }
  | { kind: "weekdays"; time: string }
  | { kind: "weekly"; time: string; days: number[] }
  | { kind: "once"; date: string; time: string }
  | { kind: "cron"; cron: string };

// Scheduled waits for its next time. Paused waits for the owner. Finished is a once routine that has run.
export const RoutineStatuses = ["scheduled", "paused", "finished"] as const;
export type RoutineStatus = (typeof RoutineStatuses)[number];

// How a run ended, or why a time passed without one. Skipped and missed times never started a run.
export const RunOutcomes = ["running", "succeeded", "no_result", "failed", "skipped", "missed"] as const;
export type RunOutcome = (typeof RunOutcomes)[number];

export const RoutineRun = obj({
  id: str(),
  routineId: str(),
  botId: str(),
  outcome: oneOf(RunOutcomes),
  // The scheduled time, or null for Run now.
  scheduledFor: nullable(int()),
  startedAt: int(),
  finishedAt: nullable(int()),
  error: nullable(str()),
  // For missed times: how many passed while the server was down, and the last of them.
  missedCount: int({ minimum: 0 }),
  missedUntil: nullable(int()),
  // The chat message the run posted: its result, or its error when it failed.
  messageId: nullable(str()),
  // The tokens the run used and what they cost, once it has used any.
  usage: nullable(Usage),
});
export type RoutineRun = Static<typeof RoutineRun>;

export const Routine = obj({
  id: str(),
  botId: str(),
  name: str(),
  prompt: str(),
  schedule: RoutineSchedule,
  timeZone: str(),
  memory: bool(),
  alert: bool(),
  status: oneOf(RoutineStatuses),
  // The bot that created the routine, or null when the owner did.
  createdBy: nullable(str()),
  nextRunAt: nullable(int()),
  running: bool(),
  lastRun: nullable(RoutineRun),
  createdAt: int(),
  updatedAt: int(),
});
export type Routine = Omit<Static<typeof Routine>, "schedule"> & { schedule: RoutineSchedule };

export const RoutineList = obj({ routines: arr(Routine) });
export type RoutineList = { routines: Routine[] };

export const RoutineRunList = obj({ runs: arr(RoutineRun) });
export type RoutineRunList = Static<typeof RoutineRunList>;

const RoutineName = str({ minLength: 1, maxLength: RoutineLimits.name });
const RoutinePrompt = str({ minLength: 1, maxLength: RoutineLimits.prompt });
const TimeZone = str({ minLength: 1, maxLength: RoutineLimits.timeZone });

// A new routine. The alert is on and memory off unless the request says otherwise.
export const RoutineCreate = obj({
  botId: str({ minLength: 1 }),
  name: RoutineName,
  prompt: RoutinePrompt,
  schedule: RoutineSchedule,
  timeZone: TimeZone,
  memory: opt(bool()),
  alert: opt(bool()),
});
export type RoutineCreate = Omit<Static<typeof RoutineCreate>, "schedule"> & { schedule: RoutineSchedule };

export const RoutineUpdate = obj({
  name: opt(RoutineName),
  prompt: opt(RoutinePrompt),
  schedule: opt(RoutineSchedule),
  timeZone: opt(TimeZone),
  memory: opt(bool()),
  alert: opt(bool()),
});
export type RoutineUpdate = Omit<Static<typeof RoutineUpdate>, "schedule"> & { schedule?: RoutineSchedule };

export const RoutineListQuery = obj({ botId: opt(str()) });
export type RoutineListQuery = Static<typeof RoutineListQuery>;

// Conversations of routine runs are named `routine:<routineId>`, so an approval says which routine asked.
export function routineConversation(routineId: string): string {
  return `routine:${routineId}`;
}
export function routineIdOfConversation(conversation: string): string | undefined {
  return conversation.startsWith("routine:") ? conversation.slice(8) : undefined;
}
