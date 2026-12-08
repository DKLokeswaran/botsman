import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall, type Message } from "@earendil-works/pi-ai";

export const SCRIPT_PROVIDER = "script";
export const SCRIPT_MODEL = "script-1";

// A scripted model for tests, built on pi-ai's faux provider, so no test spends money on a real model.
// The owner's last message decides the reply:
//   "tool <name> <json args>"  calls that tool, then reports its result
//   "slow <n>"                 streams n words slowly, for stop and steer tests
//   "fail"                     fails while `scriptSwitches.failing` is on, and answers "echo: fail" once it is off
//   "silent"                   answers with no text
//   "prompt has <word>"        answers "prompt has <word>: yes" or "no", for whether the request's prompt holds the word
//   anything else              answers "echo: <message>", cut to 200 characters
// Test switches shared by every scripted model in the process.
export const scriptSwitches = { failing: false };

export function scriptModelProvider(options: { provider?: string; contextWindow?: number } = {}) {
  const faux = fauxProvider({
    provider: options.provider ?? SCRIPT_PROVIDER,
    models: [{ id: SCRIPT_MODEL, contextWindow: options.contextWindow ?? 200_000, maxTokens: 8_000 }],
    tokensPerSecond: 400,
  });
  const respond = (context: { messages: readonly Message[]; systemPrompt?: string }) => reply(context.messages, context.systemPrompt ?? "");
  const step = (context: { messages: Message[]; systemPrompt?: string }) => {
    faux.appendResponses([step]);
    return respond(context);
  };
  faux.setResponses([step]);
  return faux;
}

function reply(messages: readonly Message[], systemPrompt: string) {
  const last = messages[messages.length - 1];
  if (last?.role === "toolResult") return fauxAssistantMessage(fauxText(`tool ${last.toolName} returned: ${textOf(last).slice(0, 2000)}`));
  const text = lastLine(textOf(last));
  const tool = /^tool (\S+) (\{.*\})$/s.exec(text);
  if (tool) return fauxAssistantMessage([fauxToolCall(tool[1]!, JSON.parse(tool[2]!))], { stopReason: "toolUse" });
  if (text === "fail" && scriptSwitches.failing) return fauxAssistantMessage([], { stopReason: "error", errorMessage: "400 invalid request (scripted failure)" });
  if (text === "silent") return fauxAssistantMessage([]);
  const asked = /^prompt has (\S+)$/.exec(text);
  if (asked) return fauxAssistantMessage(fauxText(`prompt has ${asked[1]}: ${promptHas(messages, systemPrompt, asked[1]!) ? "yes" : "no"}`));
  const slow = /^slow (\d+)$/.exec(text);
  if (slow) return fauxAssistantMessage(fauxText(Array.from({ length: Number(slow[1]) }, (_, index) => `word${index}`).join(" ")));
  return fauxAssistantMessage(fauxText(`echo: ${text.slice(0, 200)}`));
}

// Whether the system prompt, its sections, or any message before the last, holds the word.
function promptHas(messages: readonly Message[], systemPrompt: string, word: string): boolean {
  return [systemPrompt, ...messages.slice(0, -1).map((message) => textOf(message) + sectionsOf(message))].some((text) => text.includes(word));
}

// The named sections Pi keeps on a system message until it builds the request.
function sectionsOf(message: Message): string {
  const sections = (message as { sections?: Record<string, unknown> }).sections;
  return sections === undefined ? "" : Object.values(sections).filter((value) => typeof value === "string").join("\n");
}

function textOf(message: Message | undefined): string {
  if (message === undefined || !("content" in message)) return "";
  if (typeof message.content === "string") return message.content;
  return message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

// The owner's own words come last, after any memory update the server added.
function lastLine(text: string): string {
  const parts = text.split("\n\n");
  return parts[parts.length - 1]!.trim();
}
