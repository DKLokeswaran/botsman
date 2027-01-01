import { arr, bool, int, lit, nullable, num, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-schema";
import { ModelRef, ThinkingLevel } from "./bots.ts";

export const Usage = obj({
  inputTokens: int(),
  outputTokens: int(),
  cacheReadTokens: int(),
  cacheWriteTokens: int(),
  totalTokens: int(),
  cost: num(),
});
export type Usage = Static<typeof Usage>;

export const ToolCall = obj({
  id: str(),
  name: str(),
  arguments: obj({}, { open: true }),
});
export type ToolCall = { id: string; name: string; arguments: Record<string, unknown> };

// One item in a bot's chat, as the apps show it.
// `at` is when the message was written, in milliseconds, or null for entries that record no time.
export const ChatMessage = union([
  obj({ type: lit("user"), id: str(), at: nullable(int()), text: str() }),
  obj({
    type: lit("assistant"),
    id: str(),
    at: nullable(int()),
    text: str(),
    thinking: str(),
    toolCalls: arr(ToolCall),
    model: nullable(ModelRef),
    usage: nullable(Usage),
    stopReason: str(),
    error: nullable(str()),
  }),
  obj({ type: lit("tool_result"), id: str(), toolCallId: str(), toolName: str(), output: str(), isError: bool() }),
  obj({ type: lit("notice"), id: str(), kind: oneOf(["compaction", "pre_compaction_save", "reset"]), text: str() }),
  // A routine run's result, or its error when `failed`, posted into the chat without starting a reply.
  // `tookMs` is how long the run took, and `usage` its tokens and cost.
  obj({ type: lit("routine_result"), id: str(), at: nullable(int()), routineId: str(), runId: str(), name: str(), text: str(), failed: bool(), tookMs: nullable(int()), usage: nullable(Usage) }),
]);
export type ChatMessage =
  | { type: "user"; id: string; at: number | null; text: string }
  | {
      type: "assistant";
      id: string;
      at: number | null;
      text: string;
      thinking: string;
      toolCalls: ToolCall[];
      model: ModelRef | null;
      usage: Usage | null;
      stopReason: string;
      error: string | null;
    }
  | { type: "tool_result"; id: string; toolCallId: string; toolName: string; output: string; isError: boolean }
  | { type: "notice"; id: string; kind: "compaction" | "pre_compaction_save" | "reset"; text: string }
  | { type: "routine_result"; id: string; at: number | null; routineId: string; runId: string; name: string; text: string; failed: boolean; tookMs: number | null; usage: Usage | null };

export const LiveTool = obj({
  callId: str(),
  name: str(),
  status: oneOf(["pending", "running", "done"]),
  output: str(),
  awaitingApproval: nullable(str()),
});
export type LiveTool = Static<typeof LiveTool>;

export const QueuedMessage = obj({ id: str(), text: str(), mode: oneOf(["steer", "queue"]) });
export type QueuedMessage = Static<typeof QueuedMessage>;

// What is happening in a chat right now: a reply being written, tools running, messages waiting.
export const LiveState = obj({
  running: bool(),
  streamingText: str(),
  streamingThinking: str(),
  tools: arr(LiveTool),
  queued: arr(QueuedMessage),
  compacting: bool(),
  failure: nullable(obj({ reason: str(), detail: nullable(str()) })),
});
export type LiveState = Static<typeof LiveState>;

export const ChatTotals = obj({ usage: Usage });
export type ChatTotals = Static<typeof ChatTotals>;

export const ChatSettings = obj({
  model: nullable(ModelRef),
  thinkingLevel: ThinkingLevel,
});
export type ChatSettings = Static<typeof ChatSettings>;

export const ChatSnapshot = obj({
  botId: str(),
  messages: arr(ChatMessage),
  hasEarlier: bool(),
  live: LiveState,
  totals: ChatTotals,
  settings: ChatSettings,
});
export type ChatSnapshot = Omit<Static<typeof ChatSnapshot>, "messages"> & { messages: ChatMessage[] };

export const ChatHistoryPage = obj({ messages: arr(ChatMessage), hasEarlier: bool() });
export type ChatHistoryPage = { messages: ChatMessage[]; hasEarlier: boolean };

// `send` starts a reply, or queues when one is running; `steer` joins the running reply; `queue` waits for it.
export const SendModes = ["send", "steer", "queue"] as const;
export const SendMessageRequest = obj({
  text: str({ minLength: 1, maxLength: 100_000 }),
  mode: opt(oneOf(SendModes)),
  requestId: opt(str({ minLength: 1, maxLength: 200 })),
});
export type SendMessageRequest = Static<typeof SendMessageRequest>;

export const SendMessageResponse = obj({ submissionId: str(), placed: oneOf(["started", "steered", "queued"]) });
export type SendMessageResponse = Static<typeof SendMessageResponse>;

export const ChatSettingsUpdate = obj({
  model: opt(nullable(ModelRef)),
  thinkingLevel: opt(ThinkingLevel),
});
export type ChatSettingsUpdate = Static<typeof ChatSettingsUpdate>;

// How one text changed: drop this many characters from its start, then add this text at its end. `length` and
// `hash` (32-bit FNV-1a over the UTF-16 units) describe the result, so the client can check it.
export type TextChange = { drop: number; append: string; length: number; hash: number };

// What changed in one running tool. A tool not seen before is new and comes with every field; its output starts as "".
export type ToolPatch = {
  callId: string;
  name?: string;
  status?: LiveTool["status"];
  awaitingApproval?: string | null;
  output?: TextChange;
};

// What changed in a chat's live state since the previous live event on its stream. A field that's absent didn't change.
export type LivePatch = {
  running?: boolean;
  compacting?: boolean;
  failure?: LiveState["failure"];
  // The whole queue, when it changed.
  queued?: QueuedMessage[];
  // Only the tools that changed, applied after `toolsCleared`.
  tools?: ToolPatch[];
  // The round ended: every tool leaves the live state.
  toolsCleared?: true;
  streamingText?: TextChange;
  streamingThinking?: TextChange;
};

// Events on one chat's stream, each with the chat's sequence number. A snapshot carries the full live state, and
// each `live_patch` after it applies on top.
export type ChatEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "live_patch"; patch: LivePatch }
  | { type: "totals"; totals: ChatTotals }
  | { type: "settings"; settings: ChatSettings };
