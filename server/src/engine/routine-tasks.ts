import { defineDoc, defineTask, type Task } from "@earendil-works/pi-durable";

// Per conversation: the routine a run conversation belongs to. The bot's chat and other conversations keep the empty value.
export type RoutineRunState = { routineId: string | null; runId: string | null; name: string };

export const RoutineRunDoc = defineDoc<RoutineRunState>({
  kind: "botsman.routine-run",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "initial",
  initial: () => ({ routineId: null, runId: null, name: "" }),
  checkpointWhen: () => true,
});

export type RoutineTimerInput = { routineId: string; at: number };
type RoutineTimerState = { phase: "wait" } | { phase: "fire" };

// What happens when a routine's timer reaches its time. `firedAt` is when it actually woke, which is later than
// `at` when the server was down.
export type TimerFired = (routineId: string, at: number, firedAt: number) => Promise<void>;

export const ROUTINE_TIMER_TASK = "botsman.routine-timer";

// A routine's timer: sleeps until the routine's next time, tells the server it fired, and ends. The sleep survives
// crashes and restarts. A changed routine gets a new timer; the old one is aborted.
export function routineTimerTask(timerFired: TimerFired): Task<RoutineTimerInput, RoutineTimerState, null, object> {
  return defineTask<RoutineTimerInput, RoutineTimerState, null>({
    name: ROUTINE_TIMER_TASK,
    version: 1,
    initial: () => ({ phase: "wait" }),
    phases: {
      wait: (task, runtime, context) => runtime.sleepUntil(task.input.at, { phase: "fire" }, context),
      // The server records a run under the timer's time, so firing again after a crash adds no second run.
      fire: async (task, runtime, context) => {
        await timerFired(task.input.routineId, task.input.at, runtime.now());
        await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context);
      },
    },
    abort: (_task, runtime, context) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}
