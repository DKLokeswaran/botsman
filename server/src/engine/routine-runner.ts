import type { Bot, Usage } from "@botsman/protocol";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import type { Conversation, ConversationId, EntryRecord, Harness, SettledSubmissionRecord, Task, TaskId } from "@earendil-works/pi-durable";
import { ROUTINE_RESULT_KIND, toUsage } from "../events/chat-view.ts";
import { renderMemorySection } from "../memory/prompt.ts";
import { postText } from "./routine-post-text.ts";
import { MemoryDoc } from "./memory-doc.ts";
import { RoutineRunDoc, type RoutineTimerInput } from "./routine-tasks.ts";
import type { EngineServices, RoutineResultPost, RoutineRunRequest, RoutineRunResult } from "./types.ts";

type TimerTask = Task<RoutineTimerInput, { phase: "wait" } | { phase: "fire" }, null, object>;

// One bot's routine timers and run conversations, beside its chat in the same Harness.
export class RoutineRunner {
  readonly #harness: Harness;
  readonly #root: Conversation;
  readonly #timer: TimerTask;
  readonly #services: EngineServices;
  readonly #botId: string;

  constructor(harness: Harness, root: Conversation, timer: TimerTask, services: EngineServices, botId: string) {
    this.#harness = harness;
    this.#root = root;
    this.#timer = timer;
    this.#services = services;
    this.#botId = botId;
  }

  // Sets a timer for `at`. It belongs to the chat in the background, so Stop in the chat leaves it alone.
  async scheduleNextRun(routineId: string, at: number): Promise<string> {
    const id = await this.#root.commit((tx) => tx.createTask(this.#timer, { routineId, at }, { ownership: { kind: "conversation" }, background: true }), context);
    return String(id);
  }

  async cancelSchedule(timerId: string): Promise<void> {
    if (await this.timerAlive(timerId)) await this.#harness.abortTask(Number(timerId) as TaskId, context);
  }

  // Whether a timer still waits to fire.
  async timerAlive(timerId: string): Promise<boolean> {
    const task = await this.#harness.getTask(Number(timerId) as TaskId, context);
    return task !== undefined && task.state.status !== "terminal" && task.state.status !== "completing";
  }

  // A fresh conversation for one run, with the bot's chat model and folder, and the memory files only when asked.
  async createRunConversation(bot: Bot, request: RoutineRunRequest): Promise<string> {
    const settings = this.#services.chatSettings(bot);
    const memory = request.memory ? renderMemorySection(this.#services.memorySnapshot(bot.id)) : "";
    const conversation = await this.#harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: { model: settings.model, thinkingLevel: settings.thinkingLevel, cwd: bot.folder },
        init: async (tx, id) => {
          Object.assign(await tx.doc(RoutineRunDoc, id), { routineId: request.routineId, runId: request.runId, name: request.name });
          Object.assign(await tx.doc(MemoryDoc, id), { frozen: memory });
        },
      },
      context,
    );
    return String(conversation.id);
  }

  // Sends the routine's prompt and waits for the run to end. Sending again after a restart finds the same input.
  async run(conversationId: string, request: RoutineRunRequest): Promise<RoutineRunResult> {
    const conversation = await this.#conversation(conversationId);
    const submission = await conversation.submit({ type: "input", content: request.prompt, requestId: `routine-run:${request.runId}` }, context);
    const settled = await submission.wait(context);
    const entries = await this.#entries(conversation);
    const usages = entries.flatMap(usageOf);
    if (settled.status !== "done" || settled.type !== "input") {
      const missingModel = settled.status === "unanswered" && settled.reason === "no_model" ? (await conversation.agent(context)).model : undefined;
      return { status: "failed", error: failureText(settled), missingModel, usages };
    }
    const answer = entries.find((entry) => entry.id === settled.answer);
    return { status: "answered", text: answerText(answer), usages };
  }

  // Stops a run in progress, such as when its routine is deleted.
  async stop(conversationId: string): Promise<void> {
    const conversation = await this.#harness.conversation(Number(conversationId) as ConversationId, context);
    await conversation?.abort(context);
  }

  // Posts a run's result or error into the chat as a message the model sees, without starting a reply. Posting again
  // after a restart finds the same message. Returns the message's id.
  async postResult(result: RoutineResultPost): Promise<string> {
    const message = { role: "user" as const, content: postText(result), timestamp: (this.#services.now ?? Date.now)() };
    const submission = await this.#root.submit({ type: "write", entry: { kind: ROUTINE_RESULT_KIND, data: result, model: [message] }, requestId: `routine-${result.failed ? "failure" : "result"}:${result.runId}` }, context);
    const settled = await submission.wait(context);
    if (settled.status !== "done" || settled.type !== "write") throw new Error(`bot ${this.#botId}: the routine run was not posted: ${settled.status}`);
    return String(settled.entry);
  }

  async #conversation(conversationId: string): Promise<Conversation> {
    const conversation = await this.#harness.conversation(Number(conversationId) as ConversationId, context);
    if (conversation === undefined) throw new Error(`bot ${this.#botId}: run conversation ${conversationId} is missing`);
    return conversation;
  }

  async #entries(conversation: Conversation): Promise<EntryRecord[]> {
    const entries: EntryRecord[] = [];
    let cursor: Parameters<Conversation["entries"]>[2];
    do {
      const page = await conversation.entries({ order: "ascending" }, 200, cursor, context);
      entries.push(...page.items);
      cursor = page.next;
    } while (cursor !== undefined);
    return entries;
  }
}

function assistantOf(entry: EntryRecord | undefined): AssistantMessage | undefined {
  const message = entry?.model?.[0];
  return entry?.kind === "pi.assistant" && message?.role === "assistant" ? (message as AssistantMessage) : undefined;
}

// What the run's final answer said, without its thinking or tool calls.
function answerText(entry: EntryRecord | undefined): string {
  const message = assistantOf(entry);
  return (message?.content ?? []).flatMap((part) => (part.type === "text" ? [part.text] : [])).join("").trim();
}

function usageOf(entry: EntryRecord): { at: number; usage: Usage }[] {
  const message = assistantOf(entry);
  const usage = toUsage(message?.usage);
  return message === undefined || usage === null ? [] : [{ at: message.timestamp ?? Date.now(), usage }];
}

// Why a run ended without an answer, in words the owner can act on.
function failureText(settled: SettledSubmissionRecord): string {
  if (settled.status !== "unanswered") return "The run ended without an answer.";
  if (typeof settled.detail === "string" && settled.detail !== "") return settled.detail;
  const message = (settled.detail as { message?: unknown } | undefined)?.message;
  return typeof message === "string" && message !== "" ? message : `The run ended without an answer (${settled.reason}).`;
}

