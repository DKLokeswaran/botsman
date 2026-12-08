import { type Bot, type Routine, RoutineCreate, type RoutineSchedule, RoutineUpdate } from "@botsman/protocol";
import { compile, type Validator } from "@earendil-works/pi-schema";
import { ApiError } from "../errors.ts";
import type { RoutineService } from "./routine-service.ts";

type ToolArgs = {
  action?: string;
  routine_id?: string;
  name?: string;
  prompt?: string;
  schedule_kind?: RoutineSchedule["kind"];
  time?: string;
  days?: number[];
  date?: string;
  cron?: string;
  time_zone?: string;
  memory?: boolean;
  alert?: boolean;
};

type Action = (bot: Bot, args: ToolArgs, routines: RoutineService) => Promise<string>;

// The `routines` tool's actions, on the asking bot's own routines. A problem comes back as text the bot can fix.
export async function runRoutineTool(routines: RoutineService, bot: Bot, args: Record<string, unknown>): Promise<string> {
  const toolArgs = args as ToolArgs;
  const action = ACTIONS[toolArgs.action ?? ""];
  if (action === undefined) return `Unknown action "${String(toolArgs.action)}".`;
  try {
    return await action(bot, toolArgs, routines);
  } catch (error) {
    if (error instanceof ApiError || error instanceof ToolProblem) return `That didn't work: ${error.message}`;
    throw error;
  }
}

class ToolProblem extends Error {}

// The tool's fields pass the same checks and limits as the apps' requests.
const createCheck = compile(RoutineCreate);
const updateCheck = compile(RoutineUpdate);

function checked<T>(check: Validator<T>, value: T): T {
  // Fields the bot left out are undefined here, and absent in a request.
  const errors = check.errors(JSON.parse(JSON.stringify(value)));
  if (errors.length > 0) throw new ToolProblem(errors.map((error) => `${error.path || "/"} ${error.message}`).join("; "));
  return value;
}

const ACTIONS: Record<string, Action> = {
  list: async (bot, _args, routines) => routines.list(bot.id).map(describe).join("\n") || "You have no routines yet.",
  create: async (bot, args, routines) => {
    const request = { botId: bot.id, name: required(args.name, "name"), prompt: required(args.prompt, "prompt"), schedule: scheduleOf(args), timeZone: required(args.time_zone, "time_zone"), memory: args.memory, alert: args.alert };
    const routine = await routines.create(checked(createCheck, request), bot.id);
    return `Created ${describe(routine)}. The owner was told.`;
  },
  edit: async (bot, args, routines) => describe(await routines.update(own(bot, args, routines).id, checked(updateCheck, changeOf(args)))),
  pause: async (bot, args, routines) => describe(await routines.pause(own(bot, args, routines).id)),
  resume: async (bot, args, routines) => describe(await routines.resume(own(bot, args, routines).id)),
  delete: async (bot, args, routines) => {
    const routine = own(bot, args, routines);
    await routines.delete(routine.id);
    return `Deleted "${routine.name}".`;
  },
};

// The routine a bot names, which must be one of its own.
function own(bot: Bot, args: ToolArgs, routines: RoutineService): Routine {
  const routine = routines.list(bot.id).find((candidate) => candidate.id === args.routine_id);
  if (routine === undefined) throw new ToolProblem("No routine of yours has that routine_id. Use list to see them.");
  return routine;
}

function changeOf(args: ToolArgs): RoutineUpdate {
  return {
    name: args.name,
    prompt: args.prompt,
    schedule: args.schedule_kind === undefined ? undefined : scheduleOf(args),
    timeZone: args.time_zone,
    memory: args.memory,
    alert: args.alert,
  };
}

function scheduleOf(args: ToolArgs): RoutineSchedule {
  const kind = required(args.schedule_kind, "schedule_kind") as RoutineSchedule["kind"];
  if (kind === "cron") return { kind, cron: required(args.cron, "cron") };
  const time = required(args.time, "time");
  if (kind === "weekly") return { kind, time, days: args.days ?? [] };
  if (kind === "once") return { kind, time, date: required(args.date, "date") };
  return { kind, time };
}

function required(value: string | undefined, field: string): string {
  if (value === undefined || value.trim() === "") throw new ToolProblem(`The ${field} field is required for this action.`);
  return value;
}

function describe(routine: Routine): string {
  const next = routine.nextRunAt === null ? "no next run" : `next run ${new Date(routine.nextRunAt).toISOString()}`;
  return `${routine.id}: "${routine.name}", ${routine.status}, ${JSON.stringify(routine.schedule)} in ${routine.timeZone}, ${next}, memory ${routine.memory ? "on" : "off"}, alert ${routine.alert ? "on" : "off"}`;
}
