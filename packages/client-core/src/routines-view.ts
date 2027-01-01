import type { Approval, Bot, Routine, RoutineRun, RoutineSchedule, Usage } from "@botsman/protocol";
import { routineIdOfConversation } from "@botsman/protocol";
import type { ReplyQuote } from "./chat-controller.ts";
import { formatUsage } from "./format.ts";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

// The days of the week in the order the form shows them, Monday first, with their numbers from Sunday, 0.
export const WEEK_DAYS: readonly { day: number; short: string; letter: string }[] = [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, short: DAY_NAMES[day]!, letter: DAY_NAMES[day]!.charAt(0) }));

// A schedule as one short line, such as "Weekly · Mon, Wed · 08:15".
export function scheduleLabel(schedule: RoutineSchedule): string {
  if (schedule.kind === "daily") return `Daily · ${schedule.time}`;
  if (schedule.kind === "weekdays") return `Weekdays · ${schedule.time}`;
  if (schedule.kind === "weekly") return `Weekly · ${dayList(schedule.days)} · ${schedule.time}`;
  if (schedule.kind === "once") return `Once · ${schedule.date} · ${schedule.time}`;
  return `Cron · ${schedule.cron}`;
}

// Days as short names, Monday first.
function dayList(days: readonly number[]): string {
  return WEEK_DAYS.filter((entry) => days.includes(entry.day))
    .map((entry) => entry.short)
    .join(", ");
}

// An instant as a date and time on the routine's clock, such as "Tue 8 Dec, 07:00".
export function formatRoutineTime(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).replace(" at ", ", ");
}

// The small tag beside a routine's name: Running, Paused, or Finished. Scheduled routines have none.
export function routineTag(routine: Pick<Routine, "status" | "running">): string | undefined {
  if (routine.running) return "Running";
  if (routine.status === "paused") return "Paused";
  if (routine.status === "finished") return "Finished";
  return undefined;
}

// When a routine runs next, or why it won't.
export function nextRunLine(routine: Pick<Routine, "status" | "nextRunAt" | "timeZone">): string {
  if (routine.status === "paused") return "Paused. It won't run until you resume it.";
  if (routine.status === "finished") return "Finished. Edit it to give it a new date and time.";
  return routine.nextRunAt === null ? "No time left to run" : `Next run ${formatRoutineTime(routine.nextRunAt, routine.timeZone)}`;
}

// What a run's outcome means, as its history row names it.
export function runOutcomeLabel(run: Pick<RoutineRun, "outcome" | "missedCount">): string {
  if (run.outcome === "running") return "Running";
  if (run.outcome === "succeeded") return "Posted";
  if (run.outcome === "no_result") return "No result";
  if (run.outcome === "failed") return "Failed";
  if (run.outcome === "skipped") return "Skipped, previous run still running";
  return run.missedCount > 1 ? `Missed ${run.missedCount} times, server was down` : "Missed, server was down";
}

export type RunRow = { id: string; title: string; when: string; detail: string | undefined; stats: string | undefined; messageId: string | undefined; failed: boolean };

// One history row: the outcome, when it was, and more about it. What the run posted can be opened in the chat.
export function runRow(run: RoutineRun, timeZone: string): RunRow {
  const at = run.scheduledFor ?? run.startedAt;
  const when = run.outcome === "missed" && run.missedCount > 1 && run.missedUntil !== null ? `${formatRoutineTime(at, timeZone)} to ${formatRoutineTime(run.missedUntil, timeZone)}` : formatRoutineTime(at, timeZone);
  return { id: run.id, title: runOutcomeLabel(run), when, detail: runDetail(run), stats: runStats(run), messageId: run.messageId ?? undefined, failed: run.outcome === "failed" };
}

// How long a finished run took and what it cost. Skipped and missed times never ran, so they have none.
function runStats(run: RoutineRun): string | undefined {
  if (run.finishedAt === null || run.outcome === "skipped" || run.outcome === "missed") return undefined;
  return routineStats(run.finishedAt - run.startedAt, run.usage);
}

// A run's time and cost as one line, such as "Took 1m 52s · 9.2k tokens · $0.0006". Runs and results the app
// cached before runs saved their cost have neither field.
export function routineStats(tookMs: number | null | undefined, usage: Usage | null | undefined): string | undefined {
  const parts = [...(tookMs == null ? [] : [`Took ${formatDuration(tookMs)}`]), ...(usage == null ? [] : [formatUsage(usage)])];
  return parts.length === 0 ? undefined : parts.join(" · ");
}

// A length of time as "8s", "1m 52s", or "1h 5m".
export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function runDetail(run: RoutineRun): string | undefined {
  if (run.error !== null) return run.error;
  if (run.scheduledFor === null) return "Run now";
  if (run.outcome === "no_result") return "The bot had nothing to report, so nothing was posted.";
  return undefined;
}

export type RoutineCard = {
  routine: Routine;
  tag: string | undefined;
  schedule: string;
  // The alert and memory choices, and the routine's time zone.
  details: string;
  next: string;
  lastRun: string | undefined;
  createdBy: string | undefined;
};

// What a routine's card shows.
export function routineCard(routine: Routine, bots: readonly Bot[]): RoutineCard {
  const maker = routine.createdBy === null ? undefined : (bots.find((bot) => bot.id === routine.createdBy)?.name ?? "a bot");
  const last = routine.lastRun;
  return {
    routine,
    tag: routineTag(routine),
    schedule: scheduleLabel(routine.schedule),
    details: `Alert ${routine.alert ? "on" : "off"} · Memory ${routine.memory ? "on" : "off"} · ${routine.timeZone}`,
    next: nextRunLine(routine),
    lastRun: last === null ? undefined : `Last run: ${runOutcomeLabel(last)} · ${formatRoutineTime(last.scheduledFor ?? last.startedAt, routine.timeZone)}`,
    createdBy: maker === undefined ? undefined : `Created by ${maker}`,
  };
}

// The button that pauses a routine, or resumes a paused one. A finished routine has none: only an edit gives it a time.
export function pauseLabel(routine: Routine): "Pause" | "Resume" | undefined {
  if (routine.status === "finished") return undefined;
  return routine.status === "paused" ? "Resume" : "Pause";
}

export type RoutineGroup = { bot: Bot; cards: RoutineCard[] };

// Routines under their bots, in bot list order. Bots without routines are left out.
export function routineGroups(routines: readonly Routine[], bots: readonly Bot[]): RoutineGroup[] {
  return bots.map((bot) => ({ bot, cards: routines.filter((routine) => routine.botId === bot.id).map((routine) => routineCard(routine, bots)) })).filter((group) => group.cards.length > 0);
}

// The routine an approval came from, when one of its runs asked.
export function approvalRoutine(approval: Pick<Approval, "conversation">, routines: readonly Routine[]): Routine | undefined {
  const routineId = routineIdOfConversation(approval.conversation);
  return routineId === undefined ? undefined : routines.find((routine) => routine.id === routineId);
}

// The answer that covers later calls: the chat's, or the routine's for a routine run.
export function allowLaterLabel(approval: Pick<Approval, "conversation">): string {
  return routineIdOfConversation(approval.conversation) === undefined ? "Allow for this chat" : "Allow for this routine";
}

// The line above an approval that a routine run asked for, naming the routine.
export function approvalSourceLine(approval: Pick<Approval, "conversation">, routines: readonly Routine[]): string | undefined {
  if (routineIdOfConversation(approval.conversation) === undefined) return undefined;
  return `Routine · ${approvalRoutine(approval, routines)?.name ?? "deleted routine"}`;
}

// How much of a result a reply quotes.
const QUOTE_LENGTH = 500;

// A routine's result or error quoted at the top of a reply, so the bot knows which one the owner means. A long one is
// cut.
export function quoteReply(quote: ReplyQuote, reply: string): string {
  const text = quote.text.trim();
  const quoted = (text.length > QUOTE_LENGTH ? `${text.slice(0, QUOTE_LENGTH)}…` : text)
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return `> ${quote.failed ? "Error" : "Result"} of the routine "${quote.name}":\n${quoted}\n\n${reply}`;
}

// How much of a long error a chat card shows before Show more.
const FOLDED_ERROR_LENGTH = 300;
const FOLDED_ERROR_LINES = 4;

// The start of an error too long to show at once, without half of a character such as an emoji at its end, or undefined
// when it is short enough to show whole.
export function foldedError(error: string): string | undefined {
  const text = error.trimEnd();
  const start = text.split("\n").slice(0, FOLDED_ERROR_LINES).join("\n").slice(0, FOLDED_ERROR_LENGTH);
  return start.length < text.length ? `${start.replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…` : undefined;
}
