import type { Approval, Bot, ChatMessage, Routine, RoutineRun } from "@botsman/protocol";
import { expect, test } from "vitest";
import {
  allowLaterLabel,
  applyServerEvent,
  applyServerSnapshot,
  applyTemplate,
  approvalSourceLine,
  blankDraft,
  chatItems,
  draftFromRoutine,
  draftProblem,
  draftSchedule,
  draftToCreate,
  emptyChat,
  emptyServerState,
  formatRoutineTime,
  needsYouLine,
  nextRunLine,
  quoteReply,
  routineCard,
  routineGroups,
  runRow,
  scheduleLabel,
  schedulePreview,
  toggleCron,
  toggleDay,
} from "../src/index.ts";
import { foldedError, pauseLabel, routineStats } from "../src/routines-view.ts";

const KOLKATA = "Asia/Kolkata";
// Tuesday 8 December 2026, 06:00 in Kolkata.
const NOW = Date.UTC(2026, 11, 8, 0, 30);
const bot = (id: string, name: string, isMain = false) => ({ id, name, isMain }) as Bot;

function routine(fields: Partial<Routine> = {}): Routine {
  return {
    id: "r1",
    botId: "b1",
    name: "Brief",
    prompt: "Summarise",
    schedule: { kind: "daily", time: "07:00" },
    timeZone: KOLKATA,
    memory: false,
    alert: true,
    status: "scheduled",
    createdBy: null,
    nextRunAt: Date.UTC(2026, 11, 8, 1, 30),
    running: false,
    lastRun: null,
    createdAt: 1,
    updatedAt: 1,
    ...fields,
  };
}

function run(fields: Partial<RoutineRun> = {}): RoutineRun {
  return { id: "r1:1", routineId: "r1", botId: "b1", outcome: "succeeded", scheduledFor: Date.UTC(2026, 11, 8, 1, 30), startedAt: 0, finishedAt: 0, error: null, missedCount: 0, missedUntil: null, messageId: "m1", usage: null, ...fields };
}

test("labels each kind of schedule", () => {
  expect(scheduleLabel({ kind: "daily", time: "07:00" })).toBe("Daily · 07:00");
  expect(scheduleLabel({ kind: "weekdays", time: "07:00" })).toBe("Weekdays · 07:00");
  expect(scheduleLabel({ kind: "weekly", time: "08:15", days: [0, 3, 1] })).toBe("Weekly · Mon, Wed, Sun · 08:15");
  expect(scheduleLabel({ kind: "once", date: "2026-12-09", time: "07:00" })).toBe("Once · 2026-12-09 · 07:00");
  expect(scheduleLabel({ kind: "cron", cron: "0 * * * *" })).toBe("Cron · 0 * * * *");
});

test("shows times on the routine's clock", () => {
  expect(formatRoutineTime(Date.UTC(2026, 11, 8, 1, 30), KOLKATA)).toBe("Tue 8 Dec, 07:00");
});

test("a card says when the routine runs next, or why it won't", () => {
  expect(nextRunLine(routine())).toBe("Next run Tue 8 Dec, 07:00");
  expect(nextRunLine(routine({ status: "paused" }))).toMatch(/^Paused/);
  expect(nextRunLine(routine({ status: "finished", nextRunAt: null }))).toMatch(/^Finished/);
  const card = routineCard(routine({ createdBy: "b1", running: true, lastRun: run({ outcome: "no_result" }) }), [bot("b1", "Atlas")]);
  expect(card).toMatchObject({ tag: "Running", createdBy: "Created by Atlas", details: `Alert on · Memory off · ${KOLKATA}` });
  expect(card.lastRun).toBe("Last run: No result · Tue 8 Dec, 07:00");
});

test("a paused routine's button resumes it, and any other status pauses it", () => {
  expect(pauseLabel(routine({ status: "paused" }))).toBe("Resume");
  expect(pauseLabel(routine())).toBe("Pause");
  expect(pauseLabel(routine({ status: "finished", nextRunAt: null }))).toBeUndefined();
});

test("names every history outcome", () => {
  expect(runRow(run(), KOLKATA)).toMatchObject({ title: "Posted", messageId: "m1" });
  expect(runRow(run({ outcome: "no_result", messageId: null }), KOLKATA)).toMatchObject({ title: "No result", messageId: undefined });
  expect(runRow(run({ outcome: "skipped", messageId: null }), KOLKATA).title).toBe("Skipped, previous run still running");
  expect(runRow(run({ outcome: "failed", error: "Model down", messageId: null }), KOLKATA)).toMatchObject({ title: "Failed", detail: "Model down", failed: true });
  expect(runRow(run({ scheduledFor: null, startedAt: Date.UTC(2026, 11, 8, 1, 30) }), KOLKATA).detail).toBe("Run now");
  const outage = runRow(run({ outcome: "missed", missedCount: 3, missedUntil: Date.UTC(2026, 11, 10, 1, 30), messageId: null }), KOLKATA);
  expect(outage).toMatchObject({ title: "Missed 3 times, server was down", when: "Tue 8 Dec, 07:00 to Thu 10 Dec, 07:00" });
  expect(runRow(run({ outcome: "missed", missedCount: 1 }), KOLKATA).title).toBe("Missed, server was down");
});

test("a finished run shows how long it took and what it cost", () => {
  const usage = { inputTokens: 9000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 9200, cost: 0.0006 };
  expect(runRow(run({ startedAt: 0, finishedAt: 112_000, usage }), KOLKATA).stats).toBe("Took 1m 52s · 9.2k tokens · $0.0006");
  expect(runRow(run({ outcome: "failed", startedAt: 0, finishedAt: 8_000, error: "Model down" }), KOLKATA).stats).toBe("Took 8s");
  expect(runRow(run({ outcome: "running", finishedAt: null }), KOLKATA).stats).toBeUndefined();
  expect(runRow(run({ outcome: "skipped" }), KOLKATA).stats).toBeUndefined();
  expect(routineStats(3_900_000, null)).toBe("Took 1h 5m");
  expect(routineStats(undefined, undefined)).toBeUndefined();
});

test("folds only an error that is too long or has too many lines", () => {
  expect(foldedError("429 rate limit")).toBeUndefined();
  expect(foldedError("x".repeat(301))).toBe(`${"x".repeat(300)}…`);
  expect(foldedError("1\n2\n3\n4")).toBeUndefined();
  expect(foldedError("1\n2\n3\n4\n5")).toBe("1\n2\n3\n4…");
  expect(foldedError("1\n2\n3\n4\n")).toBeUndefined();
  expect(foldedError(`${"x".repeat(299)}😀 more`)).toBe(`${"x".repeat(299)}…`);
});

test("a failed run that posted its error opens in the chat", () => {
  expect(runRow(run({ outcome: "failed", error: "Model down", messageId: "m2" }), KOLKATA)).toMatchObject({ failed: true, messageId: "m2" });
});

test("groups routines under their bots, in bot order", () => {
  const groups = routineGroups([routine({ id: "a", botId: "b2" }), routine({ id: "b", botId: "b1" })], [bot("b1", "Main", true), bot("b2", "Atlas"), bot("b3", "Idle")]);
  expect(groups.map((group) => [group.bot.name, group.cards.map((card) => card.routine.id)])).toEqual([
    ["Main", ["b"]],
    ["Atlas", ["a"]],
  ]);
});

test("a new routine has the alert on, memory off, and the device's time zone", () => {
  const draft = blankDraft("b1", KOLKATA, NOW);
  expect(draft).toMatchObject({ alert: true, memory: false, timeZone: KOLKATA, date: "2026-12-08", frequency: "daily" });
  expect(draftProblem(draft, NOW)).toBe("Give the routine a name.");
  const filled = applyTemplate(draft, "brief");
  expect(draftProblem(filled, NOW)).toBeUndefined();
  expect(draftToCreate(filled)).toMatchObject({ botId: "b1", name: "Morning briefing", schedule: { kind: "weekdays", time: "07:00" }, timeZone: KOLKATA, alert: true, memory: false });
});

test("the schedule preview gives the next run, or what is wrong", () => {
  const draft = { ...blankDraft("b1", KOLKATA, NOW), name: "A", prompt: "B" };
  expect(schedulePreview(draft, NOW)).toBe(`Next run Tue 8 Dec, 09:00 (${KOLKATA})`);
  const passed = { ...draft, frequency: "once" as const, time: "05:00" };
  expect(schedulePreview(passed, NOW)).toBe("That time has already passed. Pick a later one.");
  expect(draftProblem(passed, NOW)).toBe("That time has already passed. Pick a later one.");
  expect(schedulePreview({ ...draft, cronOn: true, cron: "61 * * * *" }, NOW)).toMatch(/minute/);
  expect(schedulePreview({ ...draft, cronOn: true, cron: "0 0 30 2 *" }, NOW)).toBe("This expression never runs.");
});

test("a time zone still being typed, a time past 23:59, or a date not on the calendar stops the form", () => {
  const draft = { ...blankDraft("b1", KOLKATA, NOW), name: "A", prompt: "B" };
  for (const timeZone of ["Asia/K", ""]) expect(draftProblem({ ...draft, timeZone }, NOW)).toBe("Write a time zone, such as Europe/London.");
  expect(schedulePreview({ ...draft, time: "25:00" }, NOW)).toBe("Times run from 00:00 to 23:59.");
  expect(schedulePreview({ ...draft, frequency: "once", date: "2027-02-31" }, NOW)).toBe("That date isn't on the calendar.");
});

test("the cron field starts from the form's schedule, and a weekly routine keeps one day", () => {
  const draft = { ...blankDraft("b1", KOLKATA, NOW), frequency: "weekly" as const, time: "08:15", days: [1] };
  expect(toggleDay(draft, 1).days).toEqual([1]);
  expect(toggleDay(draft, 3).days).toEqual([1, 3]);
  const cron = toggleCron(toggleDay(draft, 3));
  expect(draftSchedule(cron)).toEqual({ kind: "cron", cron: "15 8 * * 1,3" });
  expect(draftSchedule(toggleCron(cron))).toEqual({ kind: "weekly", time: "08:15", days: [1, 3] });
});

test("editing a routine starts from its saved fields", () => {
  const draft = draftFromRoutine(routine({ schedule: { kind: "cron", cron: "0 * * * *" }, memory: true, alert: false }), NOW);
  expect(draft).toMatchObject({ cronOn: true, cron: "0 * * * *", memory: true, alert: false, name: "Brief" });
});

test("keeps routines current from the server stream", () => {
  let state = applyServerSnapshot(emptyServerState, { bots: [], approvals: [], routines: [routine({ id: "b", createdAt: 2 }), routine({ id: "a", createdAt: 1 })] } as never);
  expect(state.routines.map((item) => item.id)).toEqual(["a", "b"]);
  state = applyServerEvent(state, { type: "routine", routine: routine({ id: "a", createdAt: 1, status: "paused" }) });
  expect(state.routines.find((item) => item.id === "a")?.status).toBe("paused");
  state = applyServerEvent(state, { type: "routine_deleted", routineId: "b", botId: "b1" });
  expect(state.routines.map((item) => item.id)).toEqual(["a"]);
  state = applyServerEvent(state, { type: "bot_deleted", botId: "b1" });
  expect(state.routines).toEqual([]);
});

test("draws a routine result on its own, and the bot's routine approvals at the end of its chat", () => {
  const result: ChatMessage = { type: "routine_result", id: "m1", at: 5, routineId: "r1", runId: "r1:1", name: "Brief", text: "All clear", failed: false, tookMs: 8000, usage: null };
  const asked = { id: "p1", botId: "b1", conversation: "routine:r1", status: "pending" } as Approval;
  const other = { id: "p2", botId: "b1", conversation: "chat:b1", status: "pending" } as Approval;
  const items = chatItems({ ...emptyChat, messages: [result] }, "b1", [asked, other]);
  expect(items).toEqual([
    { kind: "routine", id: "m1", at: 5, routineId: "r1", name: "Brief", text: "All clear", failed: false, stats: "Took 8s" },
    { kind: "routine_approval", id: "approval-p1", approvalId: "p1" },
  ]);
});

test("a routine run's approval names the routine, and its lasting answer covers the routine", () => {
  const asked = { conversation: "routine:r1", memoryEdit: null } as Approval;
  expect(approvalSourceLine(asked, [routine()])).toBe("Routine · Brief");
  expect(allowLaterLabel(asked)).toBe("Allow for this routine");
  expect(allowLaterLabel({ conversation: "chat:b1" })).toBe("Allow for this chat");
  expect(approvalSourceLine({ conversation: "chat:b1" }, [])).toBeUndefined();
  expect(needsYouLine(asked, "Atlas", "Brief")).toBe("Atlas · Approval · Routine Brief");
});

test("a reply to a routine result quotes it", () => {
  expect(quoteReply({ name: "Brief", text: "Line one\nLine two", failed: false }, "Why?")).toBe('> Result of the routine "Brief":\n> Line one\n> Line two\n\nWhy?');
  expect(quoteReply({ name: "Brief", text: "x".repeat(600), failed: false }, "ok")).toContain(`${"x".repeat(500)}…`);
  expect(quoteReply({ name: "Brief", text: "429 rate limit", failed: true }, "Why?")).toBe('> Error of the routine "Brief":\n> 429 rate limit\n\nWhy?');
});
