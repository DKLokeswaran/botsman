import type { Bot, MemoryFileName, ModelRef, NoteInfo, NoteSearchHit, ThinkingLevel, Usage } from "@botsman/protocol";
import type { Models } from "@earendil-works/pi-ai";
import type { ExecutionEnv } from "@earendil-works/pi-durable/env";
import type { ViewDocs, ViewEntry } from "../events/chat-view.ts";
import type { MemorySnapshot } from "../memory/memory-files.ts";
import type { ToolCheck, ToolVerdict } from "../permissions/permission-policy.ts";

// What the `memory` tool can do for one bot. The engine owns the tool; these services own the files.
export type MemoryToolBackend = {
  listNotes(botId: string): NoteInfo[];
  readNote(botId: string, name: string): string;
  writeNote(botId: string, name: string, content: string): void;
  deleteNote(botId: string, name: string): void;
  searchNotes(botId: string, query: string): NoteSearchHit[];
  readMemory(botId: string): MemorySnapshot;
  editMemory(bot: Bot, file: MemoryFileName, content: string): void;
};

// What the `routines` tool can do for one bot, on that bot's own routines. Each action returns the text the bot reads.
export type RoutineToolBackend = (bot: Bot, args: Record<string, unknown>) => Promise<string>;

// One routine run as the engine needs it.
export type RoutineRunRequest = { readonly runId: string; readonly routineId: string; readonly name: string; readonly prompt: string; readonly memory: boolean };

// A run's result, or its error when `failed`, as posted into the chat, with how long the run took and what it cost.
export type RoutineResultPost = { runId: string; routineId: string; name: string; text: string; failed: boolean; tookMs: number; usage: Usage | null };

// How a run ended, with the usage of every reply it made.
export type RoutineRunResult =
  | { readonly status: "answered"; readonly text: string; readonly usages: { at: number; usage: Usage }[] }
  // `missingModel` is the run's own model when it was no longer available.
  | { readonly status: "failed"; readonly error: string; readonly missingModel?: ModelRef; readonly usages: { at: number; usage: Usage }[] };

// Where the main bot's `host_bash` tool runs its commands, and whether the owner has it turned on.
export type HostShellBackend = { isOn(): boolean; env(signal: AbortSignal | undefined): Promise<ExecutionEnv> };

// Everything the engine needs from the rest of the server, as plain interfaces.
export type EngineServices = {
  readonly models: Models;
  readonly sessionFile: (botId: string) => string;
  readonly currentBot: (botId: string) => Bot | undefined;
  readonly chatSettings: (bot: Bot) => { model: ModelRef | null; thinkingLevel: ThinkingLevel };
  readonly envFor: (bot: Bot) => ExecutionEnv;
  // Ends every process the bot started.
  readonly stopProcesses: (botId: string) => void;
  readonly hostShell: HostShellBackend;
  readonly beforeTool: (check: ToolCheck) => Promise<ToolVerdict>;
  readonly memoryTool: MemoryToolBackend;
  readonly memorySnapshot: (botId: string) => MemorySnapshot;
  readonly onView: (botId: string, view: ChatView) => void;
  // A routine's timer reached its time; `firedAt` is when it woke.
  readonly routineTimerFired: (botId: string, routineId: string, at: number, firedAt: number) => Promise<void>;
  readonly routineTool: RoutineToolBackend;
  readonly log: (message: string) => void;
  readonly now?: () => number;
  // How long a provider keeps a prompt cache alive after the last request.
  readonly cacheLifetimeMs?: number;
};

export type ChatView = { readonly entries: readonly ViewEntry[]; readonly docs: ViewDocs };

export type SendMode = "send" | "steer" | "queue";
export type SendResult = { readonly submissionId: string; readonly placed: "started" | "steered" | "queued" };
