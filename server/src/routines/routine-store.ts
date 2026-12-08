import { ROUTINE_HISTORY_LIMIT, type Routine, type RoutineRun, type RoutineSchedule, type RoutineStatus, type RunOutcome, type Usage } from "@botsman/protocol";
import { notFound } from "../errors.ts";
import type { Database, Row } from "../store/database.ts";

// A routine as stored, with the Pi Durable task that waits for its next time.
export type RoutineRecord = Omit<Routine, "running" | "lastRun"> & { timerId: string | null };

// A run as stored, with the Pi conversation it runs in.
export type RunRecord = RoutineRun & { conversationId: string | null };

export type NewRoutine = Pick<RoutineRecord, "id" | "botId" | "name" | "prompt" | "schedule" | "timeZone" | "memory" | "alert" | "createdBy">;
export type RoutineChange = Partial<Pick<RoutineRecord, "name" | "prompt" | "schedule" | "timeZone" | "memory" | "alert" | "status" | "nextRunAt" | "timerId">>;
export type RunChange = Partial<Pick<RunRecord, "outcome" | "finishedAt" | "error" | "conversationId" | "messageId" | "usage">>;

const ROUTINE_COLUMNS: Record<keyof RoutineChange, string> = {
  name: "name",
  prompt: "prompt",
  schedule: "schedule",
  timeZone: "time_zone",
  memory: "memory",
  alert: "alert",
  status: "status",
  nextRunAt: "next_run_at",
  timerId: "timer_id",
};

const RUN_COLUMNS: Record<keyof RunChange, string> = { outcome: "outcome", finishedAt: "finished_at", error: "error", conversationId: "conversation_id", messageId: "message_id", usage: "usage" };

// Routines and their run history in server.db.
export class RoutineStore {
  readonly #db: Database;
  readonly #now: () => number;

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db;
    this.#now = now;
  }

  create(routine: NewRoutine): RoutineRecord {
    const now = this.#now();
    this.#db
      .prepare(
        `INSERT INTO routines (id, bot_id, name, prompt, schedule, time_zone, memory, alert, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)`,
      )
      .run(routine.id, routine.botId, routine.name, routine.prompt, JSON.stringify(routine.schedule), routine.timeZone, Number(routine.memory), Number(routine.alert), routine.createdBy, now, now);
    return this.get(routine.id);
  }

  get(id: string): RoutineRecord {
    const routine = this.find(id);
    if (routine === undefined) throw notFound("Routine");
    return routine;
  }

  find(id: string): RoutineRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM routines WHERE id = ?").get(id) as Row | undefined;
    return row === undefined ? undefined : toRoutine(row);
  }

  // Routines of the given bots, oldest first.
  list(botIds: readonly string[]): RoutineRecord[] {
    if (botIds.length === 0) return [];
    const placeholders = botIds.map(() => "?").join(", ");
    const rows = this.#db.prepare(`SELECT * FROM routines WHERE bot_id IN (${placeholders}) ORDER BY created_at`).all(...botIds) as Row[];
    return rows.map(toRoutine);
  }

  update(id: string, change: RoutineChange): RoutineRecord {
    const entries = Object.entries(change).filter(([, value]) => value !== undefined) as [keyof RoutineChange, unknown][];
    const sets = entries.map(([key]) => `${ROUTINE_COLUMNS[key]} = ?`);
    const values = entries.map(([key, value]) => toColumn(key, value));
    this.#db.prepare(`UPDATE routines SET ${[...sets, "updated_at = ?"].join(", ")} WHERE id = ?`).run(...(values as never[]), this.#now(), id);
    return this.get(id);
  }

  // Removes a routine and its history.
  delete(id: string): void {
    this.#db.prepare("DELETE FROM routine_runs WHERE routine_id = ?").run(id);
    this.#db.prepare("DELETE FROM routines WHERE id = ?").run(id);
  }

  // Adds a run row. Returns false when a run with this id is already recorded, as when a timer fires again after a crash.
  addRun(run: RunRecord): boolean {
    const result = this.#db
      .prepare(
        `INSERT OR IGNORE INTO routine_runs (id, routine_id, bot_id, outcome, scheduled_for, started_at, finished_at, error, missed_count, missed_until, conversation_id, message_id, usage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(run.id, run.routineId, run.botId, run.outcome, run.scheduledFor, run.startedAt, run.finishedAt, run.error, run.missedCount, run.missedUntil, run.conversationId, run.messageId, usageColumn(run.usage));
    if (result.changes > 0) this.#trimHistory(run.routineId);
    return result.changes > 0;
  }

  getRun(id: string): RunRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM routine_runs WHERE id = ?").get(id) as Row | undefined;
    return row === undefined ? undefined : toRun(row);
  }

  updateRun(id: string, change: RunChange): RunRecord {
    const entries = Object.entries(change).filter(([, value]) => value !== undefined) as [keyof RunChange, unknown][];
    const sets = entries.map(([key]) => `${RUN_COLUMNS[key]} = ?`).join(", ");
    const values = entries.map(([key, value]) => (key === "usage" ? usageColumn(value as Usage | null) : value));
    this.#db.prepare(`UPDATE routine_runs SET ${sets} WHERE id = ?`).run(...(values as never[]), id);
    return this.getRun(id)!;
  }

  // A routine's runs, newest first.
  runs(routineId: string, limit = ROUTINE_HISTORY_LIMIT): RunRecord[] {
    const rows = this.#db.prepare("SELECT * FROM routine_runs WHERE routine_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?").all(routineId, limit) as Row[];
    return rows.map(toRun);
  }

  // The run of a routine still going, if any.
  runningRun(routineId: string): RunRecord | undefined {
    const row = this.#db.prepare("SELECT * FROM routine_runs WHERE routine_id = ? AND outcome = 'running' LIMIT 1").get(routineId) as Row | undefined;
    return row === undefined ? undefined : toRun(row);
  }

  // Every run still going, of any routine, such as those a restart interrupted.
  allRunning(): RunRecord[] {
    return (this.#db.prepare("SELECT * FROM routine_runs WHERE outcome = 'running'").all() as Row[]).map(toRun);
  }

  // The routine as the apps see it: its row, whether a run is going, and its latest run.
  view(routine: RoutineRecord): Routine {
    const { timerId: _timer, ...rest } = routine;
    const lastRun = this.runs(routine.id, 1)[0];
    return { ...rest, running: this.runningRun(routine.id) !== undefined, lastRun: lastRun === undefined ? null : publicRun(lastRun) };
  }

  #trimHistory(routineId: string): void {
    this.#db
      .prepare(
        `DELETE FROM routine_runs WHERE routine_id = ? AND outcome != 'running' AND id NOT IN
         (SELECT id FROM routine_runs WHERE routine_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?)`,
      )
      .run(routineId, routineId, ROUTINE_HISTORY_LIMIT);
  }
}

// A run as the apps see it, without the conversation it ran in.
export function publicRun(run: RunRecord): RoutineRun {
  const { conversationId: _conversation, ...rest } = run;
  return rest;
}

function toColumn(key: keyof RoutineChange, value: unknown): unknown {
  if (key === "schedule") return JSON.stringify(value);
  if (key === "memory" || key === "alert") return Number(value);
  return value;
}

function toRoutine(row: Row): RoutineRecord {
  return {
    id: String(row.id),
    botId: String(row.bot_id),
    name: String(row.name),
    prompt: String(row.prompt),
    schedule: JSON.parse(String(row.schedule)) as RoutineSchedule,
    timeZone: String(row.time_zone),
    memory: Number(row.memory) === 1,
    alert: Number(row.alert) === 1,
    status: row.status as RoutineStatus,
    createdBy: row.created_by === null ? null : String(row.created_by),
    nextRunAt: row.next_run_at === null ? null : Number(row.next_run_at),
    timerId: row.timer_id === null ? null : String(row.timer_id),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function toRun(row: Row): RunRecord {
  return {
    id: String(row.id),
    routineId: String(row.routine_id),
    botId: String(row.bot_id),
    outcome: row.outcome as RunOutcome,
    scheduledFor: row.scheduled_for === null ? null : Number(row.scheduled_for),
    startedAt: Number(row.started_at),
    finishedAt: row.finished_at === null ? null : Number(row.finished_at),
    error: row.error === null ? null : String(row.error),
    missedCount: Number(row.missed_count),
    missedUntil: row.missed_until === null ? null : Number(row.missed_until),
    conversationId: row.conversation_id === null ? null : String(row.conversation_id),
    messageId: row.message_id === null ? null : String(row.message_id),
    usage: row.usage === null || row.usage === undefined ? null : (JSON.parse(String(row.usage)) as Usage),
  };
}

function usageColumn(usage: Usage | null): string | null {
  return usage === null ? null : JSON.stringify(usage);
}
