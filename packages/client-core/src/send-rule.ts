import type { LiveState, SendMessageRequest } from "@botsman/protocol";

export type SendMode = NonNullable<SendMessageRequest["mode"]>;

type Activity = Pick<LiveState, "running" | "compacting">;

// What the apps call each way of sending. `note` explains it in the send button's menu.
const SEND_MODE_TEXT: Record<SendMode, { label: string; note: string }> = {
  send: { label: "Send", note: "Starts a reply" },
  steer: { label: "Steer", note: "Joins the current reply" },
  queue: { label: "Queue", note: "Waits until the reply ends" },
};

// Whether a bot is at work on its chat: replying, using tools, or compacting.
export function isBusy(live: Activity): boolean {
  return live.running || live.compacting;
}

// The ways of sending an app offers for a bot's state, the default first: Send while idle, Steer or Queue while busy.
// Both apps ask this, so they always show the same choices.
export function offeredSendModes(live: Activity): SendMode[] {
  return isBusy(live) ? ["steer", "queue"] : ["send"];
}

// The mode the send button and Enter use: the owner's pick while the bot's state offers it, or else the default.
export function currentSendMode(live: Activity, picked: SendMode | null): SendMode {
  const offered = offeredSendModes(live);
  return offered.find((mode) => mode === picked) ?? offered[0]!;
}

// The send button's label.
export function sendLabel(mode: SendMode): string {
  return SEND_MODE_TEXT[mode].label;
}

export type SendChoice = { mode: SendMode; label: string; note: string; chosen: boolean };

// The send button's menu, with the current mode marked.
export function sendChoices(live: Activity, picked: SendMode | null): SendChoice[] {
  const current = currentSendMode(live, picked);
  return offeredSendModes(live).map((mode) => ({ mode, ...SEND_MODE_TEXT[mode], chosen: mode === current }));
}

// The hint in the empty message box, which says what the send button will do.
export function messageHint(mode: SendMode, botName: string): string {
  if (mode === "steer") return "Steer the reply";
  if (mode === "queue") return "Queue a message";
  return `Message ${botName}`;
}
