import type { Alert, Bot, ChatMessage, RoutineCreate, RoutineRun } from "@botsman/protocol";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { RoutineStore } from "../../src/routines/routine-store.ts";
import { runRoutineTool } from "../../src/routines/routine-tool.ts";
import { ALERTS_STREAM } from "../../src/services.ts";
import type { RoutineRecord } from "../../src/routines/routine-store.ts";
import { scriptSwitches } from "../../src/testing/script-model.ts";
import { PASSWORD, setUpServer, startTestServer, tempRoot, type TestServer, waitForApproval } from "../helpers.ts";

const WAIT = { timeout: 20_000, interval: 50 };

// When test timers fire. By default a routine follows its real schedule; a test points one at the near future.
const timing: { next: (routine: RoutineRecord, after: number) => number | null | undefined } = { next: () => undefined };
const routineTiming = {
  lateLimitMs: 1_000,
  nextTime: (routine: RoutineRecord, after: number) => {
    const chosen = timing.next(routine, after);
    return chosen !== undefined ? chosen : realNext(routine, after);
  },
};
let realNext: (routine: RoutineRecord, after: number) => number | null;

describe("routines", () => {
  const root = tempRoot();
  let server: TestServer;
  let botId: string;
  const alerts: Alert[] = [];

  beforeAll(async () => {
    const { nextRunAt } = await import("@botsman/protocol");
    realNext = (routine, after) => nextRunAt(routine.schedule, routine.timeZone, after);
    server = await startTestServer(root, { routineTiming });
    botId = await setUpServer(server);
    server.botsman.services.alerts.subscribe(ALERTS_STREAM, (item) => alerts.push(item.event));
  });

  const alertAbout = (refId: string) => vi.waitFor(() => alerts.find((alert) => alert.refId === refId) ?? Promise.reject(new Error("no alert yet")), WAIT);

  afterAll(async () => {
    await server?.botsman.stop();
    root.cleanup();
  });

  const routine = (overrides: Partial<RoutineCreate> = {}): RoutineCreate => ({ botId, name: "Brief", prompt: "hello", schedule: { kind: "daily", time: "07:00" }, timeZone: "UTC", ...overrides });

  async function finishedRun(routineId: string, count = 1): Promise<RoutineRun> {
    return vi.waitFor(async () => {
      const { runs } = await server.client.routineRuns(routineId);
      const done = runs.filter((run) => run.outcome !== "running");
      if (done.length < count) throw new Error("run not finished");
      return done[0]!;
    }, WAIT);
  }

  // A routine's latest run once its message is in the chat, which for a failed run comes after the run ends.
  async function postedRun(routineId: string): Promise<RoutineRun> {
    return vi.waitFor(async () => {
      const run = (await server.client.routineRuns(routineId)).runs[0];
      if (!run?.messageId) throw new Error("run not posted");
      return run;
    }, WAIT);
  }

  async function chatMessages(): Promise<ChatMessage[]> {
    return (await server.client.chat(botId)).messages;
  }

  it("creates a routine with its first time, the alert on, and memory off", async () => {
    const created = await server.client.createRoutine(routine());
    expect(created).toMatchObject({ status: "scheduled", alert: true, memory: false, createdBy: null, running: false, lastRun: null });
    expect(created.nextRunAt).toBeGreaterThan(Date.now());
    await server.client.deleteRoutine(created.id);
  });

  it("refuses a bad cron, an unknown time zone, a date not on the calendar, and a once time that has passed", async () => {
    await expect(server.client.createRoutine(routine({ schedule: { kind: "cron", cron: "nope" } }))).rejects.toMatchObject({ status: 400 });
    await expect(server.client.createRoutine(routine({ schedule: { kind: "once", date: "2099-02-31", time: "07:00" } }))).rejects.toMatchObject({ status: 400 });
    await expect(server.client.createRoutine(routine({ timeZone: "Mars/Olympus" }))).rejects.toMatchObject({ status: 400 });
    await expect(server.client.createRoutine(routine({ schedule: { kind: "once", date: "2020-01-01", time: "07:00" } }))).rejects.toMatchObject({ status: 400 });
  });

  it("posts a run's result into the chat without a reply, and the next reply has it in context", async () => {
    const created = await server.client.createRoutine(routine({ name: "Context check", prompt: "say ROUTINEWORD" }));
    await server.client.runRoutine(created.id);
    const run = await finishedRun(created.id);
    expect(run).toMatchObject({ outcome: "succeeded", scheduledFor: null, error: null });
    const posted = (await chatMessages()).at(-1)!;
    expect(posted).toMatchObject({ type: "routine_result", id: run.messageId, name: "Context check", routineId: created.id, text: "echo: say ROUTINEWORD" });
    // The run and its posted result both carry what the run cost, and the result how long it took.
    expect(run.usage?.totalTokens).toBeGreaterThan(0);
    expect(posted.type === "routine_result" && posted.usage).toEqual(run.usage);
    expect(posted.type === "routine_result" && posted.tookMs).toBeGreaterThanOrEqual(0);
    // The alert is titled with the routine and opens with the result.
    expect(await alertAbout(run.messageId!)).toMatchObject({ kind: "routine_result", title: "Context check", body: "echo: say ROUTINEWORD" });
    // Posting starts no reply.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await chatMessages()).at(-1)).toMatchObject({ type: "routine_result" });
    await server.client.send(botId, "prompt has ROUTINEWORD");
    await vi.waitFor(async () => expect((await chatMessages()).at(-1)).toMatchObject({ type: "assistant", text: "prompt has ROUTINEWORD: yes" }), WAIT);
    await server.client.deleteRoutine(created.id);
  });

  it("loads the memory files only when the routine's memory is on", async () => {
    await server.client.saveMemory(botId, "BOT_PROFILE.md", "MEMWORD is the bot's secret.");
    const off = await server.client.createRoutine(routine({ name: "Memory off", prompt: "prompt has MEMWORD" }));
    const on = await server.client.createRoutine(routine({ name: "Memory on", prompt: "prompt has MEMWORD", memory: true }));
    await server.client.runRoutine(off.id);
    await server.client.runRoutine(on.id);
    await finishedRun(off.id);
    await finishedRun(on.id);
    const results = (await chatMessages()).flatMap((message) => (message.type === "routine_result" ? [[message.name, message.text]] : []));
    expect(results).toContainEqual(["Memory off", "prompt has MEMWORD: no"]);
    expect(results).toContainEqual(["Memory on", "prompt has MEMWORD: yes"]);
    await server.client.deleteRoutine(off.id);
    await server.client.deleteRoutine(on.id);
  });

  it("records a run with no text as no result, and posts nothing", async () => {
    const before = (await chatMessages()).length;
    const created = await server.client.createRoutine(routine({ prompt: "silent" }));
    await server.client.runRoutine(created.id);
    expect(await finishedRun(created.id)).toMatchObject({ outcome: "no_result", messageId: null });
    expect((await chatMessages()).length).toBe(before);
    await server.client.deleteRoutine(created.id);
  });

  it("posts a failed run's error into the chat, and the next reply has it in context", async () => {
    scriptSwitches.failing = true;
    try {
      const created = await server.client.createRoutine(routine({ name: "Failing", prompt: "fail" }));
      await server.client.runRoutine(created.id);
      const run = await postedRun(created.id);
      expect(run).toMatchObject({ outcome: "failed", error: "400 invalid request (scripted failure)" });
      expect(await alertAbout(created.id)).toMatchObject({ kind: "routine_failure", title: "Failing failed", body: run.error });
      expect((await chatMessages()).at(-1)).toMatchObject({ type: "routine_result", id: run.messageId, routineId: created.id, runId: run.id, name: "Failing", text: run.error, failed: true });
      await server.client.send(botId, `prompt has ${run.id}`);
      await vi.waitFor(async () => expect((await chatMessages()).at(-1)).toMatchObject({ type: "assistant", text: `prompt has ${run.id}: yes` }), WAIT);
      await server.client.deleteRoutine(created.id);
    } finally {
      scriptSwitches.failing = false;
    }
  });

  it("records and alerts a failed run at once while its post waits for a reply", async () => {
    scriptSwitches.failing = true;
    try {
      const created = await server.client.createRoutine(routine({ name: "Waiting", prompt: "fail" }));
      await server.client.send(botId, "slow 600");
      await server.client.runRoutine(created.id);
      expect(await finishedRun(created.id)).toMatchObject({ outcome: "failed", messageId: null });
      expect(await alertAbout(created.id)).toMatchObject({ kind: "routine_failure" });
      const run = await postedRun(created.id);
      expect((await chatMessages()).find((message) => message.id === run.messageId)).toMatchObject({ type: "routine_result", failed: true });
      await server.client.deleteRoutine(created.id);
    } finally {
      scriptSwitches.failing = false;
    }
  });

  it("lets the bot list a routine's runs and read one run's full error", async () => {
    scriptSwitches.failing = true;
    const created = await server.client.createRoutine(routine({ name: "Lookup", prompt: "fail" }));
    await server.client.runRoutine(created.id);
    const run = await postedRun(created.id);
    scriptSwitches.failing = false;
    const ask = (args: Record<string, unknown>) => runRoutineTool(server.botsman.services.routines, { id: botId } as Bot, { action: "runs", routine_id: created.id, ...args });
    expect(await ask({})).toMatch(new RegExp(`^${run.id}: failed, `));
    expect(await ask({ run_id: run.id })).toContain(`\n\n${run.error}`);
    expect(await ask({ run_id: "nope" })).toMatch(/no run with that run_id/);
    expect(await ask({ routine_id: "nope" })).toMatch(/No routine of yours/);
    await server.client.deleteRoutine(created.id);
  });

  it("refuses Run now while a run is going, and runs a paused routine once without resuming it", async () => {
    const created = await server.client.createRoutine(routine({ prompt: "slow 600" }));
    await server.client.routineAction(created.id, "pause");
    await server.client.runRoutine(created.id);
    await expect(server.client.runRoutine(created.id)).rejects.toMatchObject({ status: 409 });
    await finishedRun(created.id);
    expect(await server.client.routine(created.id)).toMatchObject({ status: "paused", nextRunAt: null, running: false });
    await server.client.deleteRoutine(created.id);
  });

  it("runs on its timer, and skips a time that comes while the last run is still going", async () => {
    const created = await server.client.createRoutine(routine({ name: "Timer", prompt: "slow 400" }));
    timing.next = (record, after) => (record.id === created.id ? after + 400 : undefined);
    try {
      await server.client.updateRoutine(created.id, { schedule: { kind: "daily", time: "07:01" } });
      const outcomes = async () => (await server.client.routineRuns(created.id)).runs.map((run) => run.outcome);
      await vi.waitFor(async () => expect(await outcomes()).toEqual(expect.arrayContaining(["skipped", "succeeded"])), WAIT);
      const succeeded = (await server.client.routineRuns(created.id)).runs.find((run) => run.outcome === "succeeded");
      expect(succeeded?.scheduledFor).not.toBeNull();
    } finally {
      timing.next = () => undefined;
      await server.client.routineAction(created.id, "pause");
      await server.client.deleteRoutine(created.id);
    }
  });

  it("finishes a once routine after its run", async () => {
    const created = await server.client.createRoutine(routine({ name: "Once", schedule: { kind: "once", date: "2099-01-01", time: "07:00" } }));
    let fired = false;
    timing.next = (record, after) => {
      if (record.id !== created.id) return undefined;
      if (fired) return null;
      fired = true;
      return after + 300;
    };
    await server.client.updateRoutine(created.id, { schedule: { kind: "once", date: "2099-01-02", time: "07:00" } });
    await finishedRun(created.id);
    await vi.waitFor(async () => expect(await server.client.routine(created.id)).toMatchObject({ status: "finished", nextRunAt: null }), WAIT);
    expect(await server.client.routineAction(created.id, "pause")).toMatchObject({ status: "finished" });
    timing.next = () => undefined;
    await server.client.deleteRoutine(created.id);
  });

  it("stops a run when its routine is deleted, and posts nothing", async () => {
    const before = (await chatMessages()).length;
    const created = await server.client.createRoutine(routine({ prompt: "slow 3000" }));
    await server.client.runRoutine(created.id);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await server.client.deleteRoutine(created.id);
    await expect(server.client.routine(created.id)).rejects.toMatchObject({ status: 404 });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect((await chatMessages()).length).toBe(before);
  });

  it("asks before a run leaves the bot's folder, and a grant covers the routine's later runs", async () => {
    const created = await server.client.createRoutine(routine({ prompt: 'tool read {"path":"/etc/hostname"}' }));
    await server.client.runRoutine(created.id);
    const approval = await waitForApproval(server.client, botId);
    expect(approval).toMatchObject({ conversation: `routine:${created.id}`, toolName: "read" });
    expect((await alertAbout(approval.id)).title).toMatch(/^Brief \(.+\) needs your approval$/);
    await server.client.answerApproval(approval.id, "allow_chat");
    expect(await finishedRun(created.id)).toMatchObject({ outcome: "succeeded" });
    await server.client.runRoutine(created.id);
    expect(await finishedRun(created.id, 2)).toMatchObject({ outcome: "succeeded" });
    expect((await server.client.approvals()).approvals).toEqual([]);
    await server.client.deleteRoutine(created.id);
  });

  it("lets a bot create its own routine, labelled with the bot", async () => {
    await server.client.send(botId, 'tool routines {"action":"create","name":"Bot made","prompt":"hi","schedule_kind":"weekly","time":"08:15","days":[1,3],"time_zone":"Europe/London"}');
    const made = await vi.waitFor(async () => {
      const found = (await server.client.routines(botId)).routines.find((candidate) => candidate.name === "Bot made");
      if (found === undefined) throw new Error("not created yet");
      return found;
    }, WAIT);
    expect(made).toMatchObject({ createdBy: botId, schedule: { kind: "weekly", time: "08:15", days: [1, 3] }, timeZone: "Europe/London" });
    // Creating a routine raises no alert.
    expect(alerts.some((alert) => alert.refId === made.id)).toBe(false);
    await server.client.deleteRoutine(made.id);
  });

  it("refuses a bot's routine whose fields break the limits or name a date not on the calendar", async () => {
    const name = "x".repeat(81);
    const refusals = async () => (await chatMessages()).filter((message) => message.type === "assistant" && message.text.includes("That didn't work")).length;
    const before = await refusals();
    await server.client.send(botId, `tool routines {"action":"create","name":"${name}","prompt":"hi","schedule_kind":"daily","time":"08:15","time_zone":"UTC"}`);
    await vi.waitFor(async () => expect(await refusals()).toBe(before + 1), WAIT);
    await server.client.send(botId, 'tool routines {"action":"create","name":"Bad date","prompt":"hi","schedule_kind":"once","date":"2099-02-31","time":"08:15","time_zone":"UTC"}');
    await vi.waitFor(async () => expect(await refusals()).toBe(before + 2), WAIT);
    expect((await server.client.routines(botId)).routines.map((candidate) => candidate.name)).not.toEqual(expect.arrayContaining([name, "Bad date"]));
  });

  it("pauses a deleted bot's routines, and a run it stopped keeps that reason", async () => {
    const other = await server.client.createBot({ name: "Other", defaultModel: { provider: "script", modelId: "script-1" } });
    const created = await server.client.createRoutine(routine({ botId: other.id, prompt: "slow 3000" }));
    await server.client.runRoutine(created.id);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await server.client.request("DELETE", `/api/bots/${other.id}`);
    expect((await server.client.routines()).routines.map((candidate) => candidate.id)).not.toContain(created.id);
    const store = new RoutineStore(server.botsman.services.db);
    expect(store.find(created.id)).toMatchObject({ status: "paused", nextRunAt: null });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(store.runs(created.id)[0]).toMatchObject({ outcome: "failed", error: "The bot was deleted." });
  });

  it("carries on with a run that a server stop interrupted, and raises no failure", async () => {
    const created = await server.client.createRoutine(routine({ name: "Interrupted", prompt: "slow 3000" }));
    await server.client.runRoutine(created.id);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await server.botsman.stop();
    server = await startTestServer(root, { routineTiming });
    await server.client.login(PASSWORD);
    const run = await finishedRun(created.id);
    expect(run).toMatchObject({ outcome: "succeeded", error: null });
    expect((await chatMessages()).find((message) => message.id === run.messageId)).toMatchObject({ type: "routine_result", name: "Interrupted", failed: false });
    expect(alerts.some((alert) => alert.refId === created.id)).toBe(false);
    await server.client.deleteRoutine(created.id);
  });

  it("records a time missed while the server was down, without running it", async () => {
    const created = await server.client.createRoutine(routine({ name: "Missed" }));
    const at = Date.now() + 1_500;
    timing.next = (record, after) => (record.id !== created.id ? undefined : after < at ? at : null);
    await server.client.updateRoutine(created.id, { schedule: { kind: "daily", time: "07:02" } });
    await server.botsman.stop();
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    server = await startTestServer(root, { routineTiming });
    await server.client.login(PASSWORD);
    const run = await finishedRun(created.id);
    expect(run).toMatchObject({ outcome: "missed", scheduledFor: at, missedCount: 1 });
    expect((await chatMessages()).some((message) => message.type === "routine_result" && message.name === "Missed")).toBe(false);
    timing.next = () => undefined;
  });
});
