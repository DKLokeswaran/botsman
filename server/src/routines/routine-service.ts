import { randomUUID } from "node:crypto";
import {
  type Alert,
  type Bot,
  isTimeZone,
  type ModelRef,
  nextRunAt,
  ROUTINE_LATE_LIMIT_MS,
  type Routine,
  type RoutineCreate,
  type RoutineRun,
  type RoutineSchedule,
  type RoutineUpdate,
  scheduleProblem,
  type StreamEvent,
  type Usage,
} from "@botsman/protocol";
import { alertText, type AlertText, routineFailureText } from "../alerts/alert-text.ts";
import type { Engine } from "../engine/engine.ts";
import type { RoutineRunRequest, RoutineRunResult } from "../engine/types.ts";
import { badRequest, conflict, notFound } from "../errors.ts";
import { publicRun, type RoutineRecord, type RoutineStore, type RunRecord } from "./routine-store.ts";

// How many missed times one history row counts at most, so a minute-by-minute routine after a long outage stays cheap.
const MISSED_COUNT_LIMIT = 100_000;

export type RoutineServiceParts = {
  readonly store: RoutineStore;
  readonly engine: Engine;
  // A bot that exists and isn't deleted.
  readonly liveBot: (botId: string) => Bot | undefined;
  readonly liveBotIds: () => string[];
  // The model the bot's chat uses, which its next run uses too.
  readonly chatModel: (bot: Bot) => ModelRef | null;
  // Why nothing can run on a model, or undefined when it can.
  readonly modelProblem: (model: ModelRef | null) => Promise<string | undefined>;
  readonly publish: (event: StreamEvent) => void;
  readonly alert: (kind: Alert["kind"], botId: string, refId: string, text: AlertText) => void;
  readonly recordUsage: (botId: string, at: number, usage: Usage) => void;
  readonly log: (message: string) => void;
  readonly now?: () => number;
  // The routine's next time after `after`. Tests replace it to fire timers without waiting for the clock.
  readonly nextTime?: (routine: RoutineRecord, after: number) => number | null;
  readonly lateLimitMs?: number;
};

// Routines: their settings, their timers, and their runs, from the first timer to the result in the bot's chat.
export class RoutineService {
  readonly #parts: RoutineServiceParts;
  readonly #store: RoutineStore;
  #shuttingDown = false;

  constructor(parts: RoutineServiceParts) {
    this.#parts = parts;
    this.#store = parts.store;
  }

  // Routines of every live bot, or of one.
  list(botId?: string): Routine[] {
    const botIds = this.#parts.liveBotIds().filter((id) => botId === undefined || id === botId);
    return this.#store.list(botIds).map((routine) => this.#store.view(routine));
  }

  get(id: string): Routine {
    return this.#store.view(this.#record(id));
  }

  // A routine's name, or undefined once it is deleted.
  nameOf(id: string): string | undefined {
    return this.#store.find(id)?.name;
  }

  runs(id: string): RoutineRun[] {
    return this.#store.runs(this.#record(id).id).map(publicRun);
  }

  // Creates a routine and sets its first timer.
  async create(request: RoutineCreate, createdBy: string | null = null): Promise<Routine> {
    const bot = this.#bot(request.botId);
    checkSchedule(request.schedule, request.timeZone);
    const draft = { id: randomUUID(), botId: bot.id, name: request.name.trim(), prompt: request.prompt, schedule: request.schedule, timeZone: request.timeZone, memory: request.memory ?? false, alert: request.alert ?? true, createdBy };
    if (this.#nextTime({ ...draft, timerId: null } as RoutineRecord, this.#now()) === null) throw badRequest("That time has already passed. Pick a time in the future.");
    const created = this.#store.create(draft);
    await this.#arm(created);
    return this.#changed(created.id);
  }

  // Changes a routine. A new schedule replaces a Scheduled routine's timer, and gives a Finished one a new time.
  async update(id: string, change: RoutineUpdate): Promise<Routine> {
    const routine = this.#record(id);
    const schedule = change.schedule ?? routine.schedule;
    const timeZone = change.timeZone ?? routine.timeZone;
    checkSchedule(schedule, timeZone);
    const timing = change.schedule !== undefined || change.timeZone !== undefined;
    const updated = this.#store.update(id, { name: change.name?.trim(), prompt: change.prompt, memory: change.memory, alert: change.alert, schedule, timeZone });
    if (timing && updated.status !== "paused") await this.#rearm(updated);
    return this.#changed(id);
  }

  // Stops a Scheduled routine's timer. A Paused or Finished routine stays as it is.
  async pause(id: string): Promise<Routine> {
    const routine = this.#record(id);
    if (routine.status !== "scheduled") return this.#store.view(routine);
    await this.#cancelTimer(routine);
    this.#store.update(id, { status: "paused", nextRunAt: null, timerId: null });
    return this.#changed(id);
  }

  async resume(id: string): Promise<Routine> {
    const routine = this.#record(id);
    if (routine.status !== "paused") return this.#store.view(routine);
    if (this.#nextTime(routine, this.#now()) === null) throw conflict("This routine has no time left to run. Edit it to give it a new date and time.");
    await this.#arm(this.#store.update(id, { status: "scheduled" }));
    return this.#changed(id);
  }

  // Removes a routine and its history. A run in progress is stopped and posts nothing.
  async delete(id: string): Promise<void> {
    const routine = this.#record(id);
    const bot = this.#parts.liveBot(routine.botId);
    await this.#cancelTimer(routine);
    const running = this.#store.runningRun(id);
    this.#store.delete(id);
    if (bot !== undefined && running?.conversationId) await this.#parts.engine.stopRoutineRun(bot, running.conversationId).catch((error) => this.#log(routine, `stopping its run failed: ${String(error)}`));
    this.#parts.publish({ type: "routine_deleted", routineId: id, botId: routine.botId });
  }

  // Runs a routine once, straight away, whatever its status. Refused while a run is going.
  runNow(id: string): RoutineRun {
    const routine = this.#record(id);
    if (this.#store.runningRun(id) !== undefined) throw conflict("This routine is already running.");
    return publicRun(this.#startRun(routine, randomUUID(), null));
  }

  // A routine's timer reached its time: a late timer records a missed time, a busy routine a skipped one, and
  // otherwise a run starts. Then the next timer is set. A timer firing again after a crash changes nothing.
  async timerFired(routineId: string, at: number, firedAt: number): Promise<void> {
    const routine = this.#store.find(routineId);
    if (routine === undefined || routine.status !== "scheduled" || routine.nextRunAt !== at) return;
    const runId = `${routineId}:${at}`;
    if (firedAt - at > (this.#parts.lateLimitMs ?? ROUTINE_LATE_LIMIT_MS)) this.#recordMissed(routine, runId, at, firedAt);
    else if (this.#store.runningRun(routineId) !== undefined && this.#store.getRun(runId) === undefined) this.#recordSkipped(routine, runId, at);
    else if (this.#store.getRun(runId) === undefined) this.#startRun(routine, runId, at);
    await this.#arm(this.#store.get(routineId), firedAt);
    this.#finishIfDone(routineId);
    this.#changed(routineId);
  }

  // After a restart: runs a crash or a stop interrupted carry on, and every Scheduled routine gets a timer if it lost its own.
  async resumeAll(): Promise<void> {
    for (const run of this.#store.allRunning()) this.#resumeRun(run);
    for (const routine of this.#store.list(this.#parts.liveBotIds())) {
      if (routine.status === "scheduled" && !(await this.#timerAlive(routine))) await this.#arm(routine);
    }
  }

  // The server is stopping. Runs it interrupts stay running, and `resumeAll` carries them on after the restart.
  shutDown(): void {
    this.#shuttingDown = true;
  }

  // A deleted bot's routines pause, and any run in progress ends as failed. Their timers and runs stop when the bot's
  // engine closes, which comes next.
  botDeleted(botId: string): void {
    for (const routine of this.#store.list([botId])) {
      this.#store.update(routine.id, { status: "paused", nextRunAt: null, timerId: null });
      const running = this.#store.runningRun(routine.id);
      if (running !== undefined) this.#store.updateRun(running.id, { outcome: "failed", finishedAt: this.#now(), error: "The bot was deleted." });
    }
  }

  #startRun(routine: RoutineRecord, runId: string, scheduledFor: number | null): RunRecord {
    const run: RunRecord = { id: runId, routineId: routine.id, botId: routine.botId, outcome: "running", scheduledFor, startedAt: this.#now(), finishedAt: null, error: null, missedCount: 0, missedUntil: null, conversationId: null, messageId: null, usage: null };
    this.#store.addRun(run);
    this.#runChanged(run);
    this.#changed(routine.id);
    void this.#execute(runId);
    return run;
  }

  #resumeRun(run: RunRecord): void {
    if (this.#parts.liveBot(run.botId) === undefined || this.#store.find(run.routineId) === undefined) {
      this.#store.updateRun(run.id, { outcome: "failed", finishedAt: this.#now(), error: "The bot was deleted." });
      return;
    }
    void this.#execute(run.id);
  }

  // Runs the prompt in the run's own conversation, then records how it ended and posts the result.
  async #execute(runId: string): Promise<void> {
    try {
      const outcome = await this.#runToEnd(runId);
      if (outcome !== undefined) this.#finishRun(runId, outcome);
    } catch (error) {
      // A run already ended elsewhere, such as by its bot's deletion, keeps the reason it ended with.
      if (this.#store.getRun(runId)?.outcome === "running") this.#finishRun(runId, { outcome: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  }

  async #runToEnd(runId: string): Promise<RunEnd | undefined> {
    const run = this.#store.getRun(runId)!;
    const routine = this.#store.get(run.routineId);
    const bot = this.#bot(routine.botId);
    const request = { runId, routineId: routine.id, name: routine.name, prompt: routine.prompt, memory: routine.memory };
    const conversationId = run.conversationId ?? (await this.#startConversation(bot, request));
    // A run ended while its conversation was being made, by its routine's or its bot's deletion, stops before the prompt.
    if (this.#store.getRun(runId)?.outcome !== "running") return undefined;
    if (run.conversationId === null) this.#store.updateRun(runId, { conversationId });
    const result = await this.#parts.engine.runRoutine(bot, conversationId, request);
    // A routine deleted while it ran posts nothing; its history went with it.
    if (this.#store.getRun(runId) === undefined || this.#store.getRun(runId)!.outcome !== "running") return undefined;
    for (const { at, usage } of result.usages) this.#parts.recordUsage(bot.id, at, usage);
    const usage = this.#store.updateRun(runId, { usage: totalUsage(result.usages.map((part) => part.usage)) }).usage;
    if (result.status === "failed") return { outcome: "failed", error: await this.#failureReason(result) };
    if (result.text === "") return { outcome: "no_result" };
    const post = { runId, routineId: routine.id, name: routine.name, text: result.text, failed: false, tookMs: this.#now() - run.startedAt, usage };
    const messageId = await this.#parts.engine.postRoutineRun(bot, post);
    return { outcome: "succeeded", messageId, text: result.text };
  }

  // Why a run failed. When its model was removed after it started, that is the reason a chat on that model gives.
  async #failureReason(result: RoutineRunResult & { status: "failed" }): Promise<string> {
    const problem = result.missingModel && (await this.#parts.modelProblem(result.missingModel));
    return problem ?? result.error;
  }

  // A run whose model can't run fails here, with the reason its chat gives.
  async #startConversation(bot: Bot, request: RoutineRunRequest): Promise<string> {
    const problem = await this.#parts.modelProblem(this.#parts.chatModel(bot));
    if (problem !== undefined) throw new Error(problem);
    return this.#parts.engine.createRunConversation(bot, request);
  }

  #finishRun(runId: string, end: RunEnd): void {
    if (this.#shuttingDown && end.outcome === "failed") return;
    const run = this.#store.updateRun(runId, { outcome: end.outcome, finishedAt: this.#now(), error: end.error ?? null, messageId: end.messageId ?? null });
    const routine = this.#store.find(run.routineId);
    if (routine !== undefined) this.#alertEnd(routine, end);
    this.#runChanged(run);
    if (routine === undefined) return;
    this.#finishIfDone(routine.id);
    this.#changed(routine.id);
    if (end.outcome === "failed") void this.#postFailure(routine, run).catch((error) => this.#log(routine, `posting its failed run failed: ${String(error)}`));
  }

  // Posts a failed run's error into the chat, then points the run at that message. The run has already ended and
  // alerted, since the post can wait a long time for a reply in progress.
  async #postFailure(routine: RoutineRecord, run: RunRecord): Promise<void> {
    const post = { runId: run.id, routineId: routine.id, name: routine.name, text: run.error!, failed: true, tookMs: run.finishedAt! - run.startedAt, usage: run.usage };
    const messageId = await this.#parts.engine.postRoutineRun(this.#bot(routine.botId), post);
    // The routine may have been deleted, or the run dropped from its history, while the post waited.
    if (this.#store.getRun(run.id) === undefined) return;
    this.#runChanged(this.#store.updateRun(run.id, { messageId }));
    this.#changed(routine.id);
  }

  // A failed run alerts with its error, and a result alerts when the routine's own alert is on.
  #alertEnd(routine: RoutineRecord, end: RunEnd): void {
    if (end.outcome === "failed") this.#parts.alert("routine_failure", routine.botId, routine.id, routineFailureText(routine.name, end.error!));
    if (end.outcome === "succeeded" && routine.alert) this.#parts.alert("routine_result", routine.botId, end.messageId!, alertText(routine.name, end.text!));
  }

  #recordMissed(routine: RoutineRecord, runId: string, at: number, firedAt: number): void {
    const missed = this.#missedTimes(routine, at, firedAt);
    const run: RunRecord = { id: runId, routineId: routine.id, botId: routine.botId, outcome: "missed", scheduledFor: at, startedAt: this.#now(), finishedAt: this.#now(), error: null, missedCount: missed.count, missedUntil: missed.last, conversationId: null, messageId: null, usage: null };
    if (this.#store.addRun(run)) this.#runChanged(run);
  }

  #recordSkipped(routine: RoutineRecord, runId: string, at: number): void {
    const run: RunRecord = { id: runId, routineId: routine.id, botId: routine.botId, outcome: "skipped", scheduledFor: at, startedAt: this.#now(), finishedAt: this.#now(), error: null, missedCount: 0, missedUntil: null, conversationId: null, messageId: null, usage: null };
    if (this.#store.addRun(run)) this.#runChanged(run);
  }

  // Every time from `at` up to when the timer woke, which all passed while the server was down.
  #missedTimes(routine: RoutineRecord, at: number, firedAt: number): { count: number; last: number } {
    let count = 1;
    let last = at;
    for (let next = this.#nextTime(routine, at); next !== null && next <= firedAt && count < MISSED_COUNT_LIMIT; next = this.#nextTime(routine, next)) {
      count++;
      last = next;
    }
    return { count, last };
  }

  // Sets the timer for the routine's next time after `after`. With none left, a once routine is done.
  async #arm(routine: RoutineRecord, after = this.#now()): Promise<void> {
    const next = this.#nextTime(routine, after);
    if (next === null) {
      this.#store.update(routine.id, { nextRunAt: null, timerId: null });
      return;
    }
    const bot = this.#bot(routine.botId);
    const timerId = await this.#parts.engine.scheduleNextRun(bot, routine.id, next);
    this.#store.update(routine.id, { status: "scheduled", nextRunAt: next, timerId });
  }

  async #rearm(routine: RoutineRecord): Promise<void> {
    await this.#cancelTimer(routine);
    await this.#arm(this.#store.update(routine.id, { status: "scheduled", nextRunAt: null, timerId: null }));
    this.#finishIfDone(routine.id);
  }

  // A Scheduled routine with no next time and no run going has finished.
  #finishIfDone(routineId: string): void {
    const routine = this.#store.find(routineId);
    if (routine?.status === "scheduled" && routine.nextRunAt === null && this.#store.runningRun(routineId) === undefined) this.#store.update(routineId, { status: "finished" });
  }

  async #cancelTimer(routine: RoutineRecord): Promise<void> {
    const bot = this.#parts.liveBot(routine.botId);
    if (routine.timerId === null || bot === undefined) return;
    await this.#parts.engine.cancelSchedule(bot, routine.timerId).catch((error) => this.#log(routine, `cancelling its timer failed: ${String(error)}`));
  }

  async #timerAlive(routine: RoutineRecord): Promise<boolean> {
    const bot = this.#parts.liveBot(routine.botId);
    return routine.timerId !== null && bot !== undefined && (await this.#parts.engine.timerAlive(bot, routine.timerId));
  }

  #nextTime(routine: RoutineRecord, after: number): number | null {
    return (this.#parts.nextTime ?? defaultNextTime)(routine, after);
  }

  #record(id: string): RoutineRecord {
    const routine = this.#store.find(id);
    if (routine === undefined || this.#parts.liveBot(routine.botId) === undefined) throw notFound("Routine");
    return routine;
  }

  #bot(botId: string): Bot {
    const bot = this.#parts.liveBot(botId);
    if (bot === undefined) throw notFound("Bot");
    return bot;
  }

  // Tells every app about the routine as it now stands.
  #changed(id: string): Routine {
    const routine = this.#store.view(this.#store.get(id));
    this.#parts.publish({ type: "routine", routine });
    return routine;
  }

  #runChanged(run: RunRecord): void {
    this.#parts.publish({ type: "routine_run", run: publicRun(run) });
  }

  #now(): number {
    return (this.#parts.now ?? Date.now)();
  }

  #log(routine: RoutineRecord, message: string): void {
    this.#parts.log(`routine ${routine.id} of bot ${routine.botId}: ${message}`);
  }
}

type RunEnd = { outcome: "succeeded" | "no_result" | "failed"; error?: string; messageId?: string; text?: string };

// Every reply's tokens and cost added up, or null when there were none.
function totalUsage(usages: readonly Usage[]): Usage | null {
  if (usages.length === 0) return null;
  return usages.reduce((sum, usage) => ({
    inputTokens: sum.inputTokens + usage.inputTokens,
    outputTokens: sum.outputTokens + usage.outputTokens,
    cacheReadTokens: sum.cacheReadTokens + usage.cacheReadTokens,
    cacheWriteTokens: sum.cacheWriteTokens + usage.cacheWriteTokens,
    totalTokens: sum.totalTokens + usage.totalTokens,
    cost: sum.cost + usage.cost,
  }));
}

function defaultNextTime(routine: RoutineRecord, after: number): number | null {
  return nextRunAt(routine.schedule, routine.timeZone, after);
}

function checkSchedule(schedule: RoutineSchedule, timeZone: string): void {
  if (!isTimeZone(timeZone)) throw badRequest(`"${timeZone}" isn't a time zone this server knows.`);
  const problem = scheduleProblem(schedule);
  if (problem !== undefined) throw badRequest(problem);
}
