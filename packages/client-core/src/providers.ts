import type { Bot, ChatSettings, LoginStep, ModelInfo, ModelRef, Provider, ProviderLogin, ThinkingLevel } from "@botsman/protocol";
import { ThinkingLevels } from "@botsman/protocol";
import { selectedModels } from "./model-selection.ts";

type Prompt = Extract<LoginStep, { type: "prompt" }>;

// What a sign-in screen shows: the address to open, a code to enter there, the question waiting for an answer,
// the latest progress line, and how it ended.
export type LoginView = {
  link: { url: string; instructions: string | null } | undefined;
  code: { userCode: string; verificationUri: string } | undefined;
  prompt: Prompt | undefined;
  progress: string | undefined;
  outcome: "running" | "connected" | "failed" | "cancelled";
  error: string | undefined;
};

export function loginView(login: ProviderLogin): LoginView {
  const latest = <T extends LoginStep["type"]>(type: T) => login.steps.findLast((step): step is Extract<LoginStep, { type: T }> => step.type === type);
  const prompt = login.steps.find((step): step is Prompt => step.type === "prompt" && step.promptId === login.pendingPrompt);
  const link = latest("auth_url");
  const code = latest("device_code");
  const progress = login.steps.findLast((step) => step.type === "progress" || step.type === "info") as { message: string } | undefined;
  return {
    link: link === undefined ? undefined : { url: link.url, instructions: link.instructions },
    code: code === undefined ? undefined : { userCode: code.userCode, verificationUri: code.verificationUri },
    prompt,
    progress: progress?.message,
    outcome: login.status === "succeeded" ? "connected" : login.status,
    error: login.error ?? undefined,
  };
}

// The line a sign-in ends with, or its progress while it runs, and how the line should read.
export function loginLine(view: LoginView): { tone: "muted" | "good" | "bad"; text: string } | undefined {
  if (view.outcome === "connected") return { tone: "good", text: "Connected." };
  if (view.outcome !== "running") return { tone: "bad", text: view.error ?? "The sign-in stopped." };
  return view.progress === undefined ? undefined : { tone: "muted", text: view.progress };
}

// The ways to connect a provider, as its form's switch labels them, or undefined when there is nothing to switch.
export function connectMethods(provider: Pick<Provider, "methods" | "oauthLabel">): { value: Provider["methods"][number]; label: string }[] | undefined {
  if (provider.methods.length < 2) return undefined;
  return provider.methods.map((value) => ({ value, label: value === "api_key" ? "API key" : (provider.oauthLabel ?? "Sign in") }));
}

// A provider's status line in the list.
export function providerStatus(connected: boolean, connectedWith: "api_key" | "oauth" | null): string {
  if (!connected) return "Not connected";
  return connectedWith === "oauth" ? "Connected with a sign-in" : "Connected with an API key";
}

// A provider as its row in the list shows it: its status, with how many of its models are selected once they have loaded,
// and the button that opens its settings.
export type ProviderRow = { id: string; name: string; connected: boolean; status: string; openLabel: string };

export function providerRow(provider: Provider, models: readonly ModelInfo[] | undefined): ProviderRow {
  const { id, name, connected } = provider;
  const own = models?.filter((model) => model.provider === id);
  const count = connected && own !== undefined ? ` · ${selectedModels(own).length} selected` : "";
  return { id, name, connected, status: `${providerStatus(connected, provider.connectedWith)}${count}`, openLabel: connected ? "Settings" : "Connect" };
}

// The reasoning levels a model offers, from Pi's catalog on the server. Servers older than that list send only whether
// the model reasons.
export function effortChoices(model: ModelInfo | undefined): readonly ThinkingLevel[] {
  if (model?.thinkingLevels !== undefined) return model.thinkingLevels;
  return model === undefined || model.reasoning ? ThinkingLevels.filter((level) => level !== "max") : ["off"];
}

export type PickerScope = "chat" | "bot";

// What the picker can change, as its switch labels them.
export const PICKER_SCOPES: readonly { value: PickerScope; label: string }[] = [
  { value: "chat", label: "This chat" },
  { value: "bot", label: "Bot default" },
];

// What the picker changes in each scope, and the line that explains it.
export function pickerValue(scope: PickerScope, chat: ChatSettings, bot: Pick<Bot, "name" | "defaultModel" | "thinkingLevel">): { model: ModelRef | null; thinkingLevel: ThinkingLevel; note: string } {
  if (scope === "bot") return { model: bot.defaultModel, thinkingLevel: bot.thinkingLevel, note: `This changes ${bot.name} everywhere a chat hasn't picked its own.` };
  return { model: chat.model, thinkingLevel: chat.thinkingLevel, note: "This changes only the open chat." };
}

// The level a chat really runs at. A level the model lacks moves to the next one up it has, else the next one down,
// as Pi does when it sends the request.
export function shownEffort(model: ModelInfo | undefined, level: ThinkingLevel): ThinkingLevel {
  const choices = effortChoices(model);
  if (choices.includes(level)) return level;
  const wanted = ThinkingLevels.indexOf(level);
  const higher = ThinkingLevels.slice(wanted + 1).find((candidate) => choices.includes(candidate));
  const lower = ThinkingLevels.slice(0, wanted).reverse().find((candidate) => choices.includes(candidate));
  return higher ?? lower ?? choices[0] ?? "off";
}
