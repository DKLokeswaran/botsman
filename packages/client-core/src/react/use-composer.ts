import { useState } from "react";
import type { ChatController } from "../chat-controller.ts";
import { quoteReply } from "../routines-view.ts";
import { currentSendMode, isBusy, messageHint, sendChoices, sendLabel, type SendMode } from "../send-rule.ts";
import { exactCommand, runCommand, type SlashCommand, type SlashScreen, slashMatches } from "../slash.ts";
import { useAction } from "./use-action.ts";
import { useStore } from "./use-server-state.ts";

// The message box's text and what it does: sending, running a command typed or picked from the list, and stopping
// the reply. `matches` lists the commands for a message that starts with /. While the bot is busy, `choices` lists the
// ways of sending and `pickMode` switches between them. `openScreen` takes the owner to the screen a command opens.
export function useComposer(chat: ChatController, botName: string, openScreen: (screen: SlashScreen, botId: string) => void) {
  const [text, setText] = useState("");
  const replyTo = useStore(chat.replyTo);
  const { live } = useStore(chat.state);
  const picked = useStore(chat.pickedMode);
  const stop = useAction(() => chat.stop());
  const command = useAction(async (picked: SlashCommand) => {
    setText("");
    const action = await runCommand(picked, chat);
    if (action.kind === "open") openScreen(action.screen, chat.botId);
  });

  // A message that is exactly a command runs it instead of reaching the bot. A reply to a routine result quotes it.
  const send = () => {
    const message = text.trim();
    if (message === "") return;
    const named = exactCommand(message);
    if (named !== undefined) return void command.run(named);
    setText("");
    chat.replyTo.set(null);
    void chat.send(replyTo === null ? message : quoteReply(replyTo.name, replyTo.text, message));
  };

  const pickMode = (mode: SendMode) => chat.pickedMode.set(mode);
  const current = currentSendMode(live, picked);
  const label = `Message ${botName}`;
  // The chip above the message box while replying to a routine result.
  const replyChip = replyTo === null ? undefined : `Replying to ${replyTo.name}`;
  const cancelReply = () => chat.replyTo.set(null);
  return { text, setText, label, placeholder: messageHint(current, botName), busy: isBusy(live), sendLabel: sendLabel(current), choices: sendChoices(live, picked), pickMode, matches: slashMatches(text), empty: text.trim() === "", send, command, stop, replyChip, cancelReply };
}
