import { type ChatController, modelChipLabel, type SlashCommand, type SlashScreen, type Bot, type ChatSettings } from "@botsman/client-core";
import { useComposer, useModels } from "@botsman/client-core/react";
import { ICONS, MENU_ARROW, SEND_ARROW, STOP_SQUARE } from "@botsman/tokens";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MarkIcon } from "./avatar.tsx";
import { memoryHref, notesHref } from "../use-route.ts";
import { ModelPicker } from "./model-picker.tsx";
import { Button } from "./ui/button.tsx";

// Where the owner writes. Enter does what the send button does, and Shift+Enter starts a new line. A message starting
// with / offers commands. Below the text: the attach and image buttons, the model chip that opens the model picker, and Send, or Steer with its menu and Stop while the bot works.
export function Composer({ chat, bot, settings }: { chat: ChatController; bot: Bot; settings: ChatSettings }) {
  const composing = useComposer(chat, bot.name, (screen, botId) => (window.location.hash = screenHref(screen, botId)));
  const { text, setText, label, placeholder, matches, send, command, replyChip, cancelReply } = composing;
  const [picking, setPicking] = useState(false);
  const { models } = useModels();
  const input = useAutoGrow(text);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  };

  const box = useCloseOnOutside(picking, () => setPicking(false));
  return (
    <div ref={box} className="relative flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      {picking ? <ModelPicker chat={{ controller: chat, settings }} bot={bot} onClose={() => setPicking(false)} className="absolute right-0 bottom-full z-10 mb-2 w-80" /> : null}
      {matches === undefined ? null : <SlashMenu matches={matches} onPick={(picked) => void command.run(picked)} />}
      {command.error === undefined ? null : <p className="text-sm text-destructive">{command.error}</p>}
      <ReplyChip text={replyChip} onCancel={cancelReply} />
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        ref={input}
        rows={1}
        placeholder={placeholder}
        aria-label={label}
        className="max-h-[40vh] resize-none overflow-y-auto bg-transparent px-1 py-1 outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center gap-2">
        <ComingSoon label="Attach a file" paths={ICONS.attach} />
        <ComingSoon label="Add an image" paths={ICONS.image} />
        <span className="flex-1" />
        <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)} className="truncate rounded-md bg-muted px-2.5 py-1.5 text-xs font-semibold hover:bg-accent">
          {modelChipLabel(settings, models)}
        </button>
        <SendButtons composing={composing} onPicked={() => input.current?.focus()} />
      </div>
    </div>
  );
}

type Composing = ReturnType<typeof useComposer>;

// The routine result the next message replies to, with a way to stop replying.
function ReplyChip({ text, onCancel }: { text: string | undefined; onCancel: () => void }) {
  if (text === undefined) return null;
  return (
    <div className="flex items-center gap-2 self-start rounded-md bg-muted px-2.5 py-1 text-xs font-semibold">
      <span>{text}</span>
      <button type="button" aria-label="Stop replying" className="rounded-md px-1 hover:bg-accent" onClick={onCancel}>
        ×
      </button>
    </div>
  );
}

// Send while the bot is idle. While it works: Steer or Queue, and Stop.
function SendButtons({ composing, onPicked }: { composing: Composing; onPicked: () => void }) {
  const { busy, empty, send, sendLabel, stop } = composing;
  return busy ? (
    <>
      <SendMenuButton composing={composing} onPicked={onPicked} />
      <Button variant="danger" disabled={stop.busy} onClick={() => void stop.run()}>
        <span aria-hidden className="bg-current" style={{ width: STOP_SQUARE.size, height: STOP_SQUARE.size, borderRadius: STOP_SQUARE.corner }} /> Stop
      </Button>
    </>
  ) : (
    <button type="button" aria-label={sendLabel} disabled={empty} onClick={send} className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40">
      <MarkIcon paths={SEND_ARROW.paths} size={18} stroke={SEND_ARROW.stroke} />
    </button>
  );
}

// Sends in the current mode. The arrow beside it opens a menu that switches the mode without sending.
function SendMenuButton({ composing, onPicked }: { composing: Composing; onPicked: () => void }) {
  const { empty, send, sendLabel, choices, pickMode } = composing;
  const [open, setOpen] = useState(false);
  const box = useCloseOnOutside(open, () => setOpen(false));
  const pick = (mode: Composing["choices"][number]["mode"]) => {
    pickMode(mode);
    setOpen(false);
    onPicked();
  };
  const sendAndClose = () => {
    setOpen(false);
    send();
  };
  return (
    <div ref={box} className="relative flex gap-px" onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <Button variant="primary" className="rounded-r-none" disabled={empty} onClick={sendAndClose}>
        {sendLabel}
      </Button>
      <Button variant="primary" className="rounded-l-none px-2" aria-label="Change how to send" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MarkIcon paths={MENU_ARROW.paths} size={MENU_ARROW.size} stroke={MENU_ARROW.stroke} />
      </Button>
      {open ? (
        <div role="menu" aria-label="How to send" className="absolute right-0 bottom-full z-10 mb-2 flex w-56 flex-col rounded-lg border border-border bg-card p-1">
          {choices.map((choice) => (
            <button key={choice.mode} type="button" role="menuitemradio" aria-checked={choice.chosen} onClick={() => pick(choice.mode)} className={`flex flex-col rounded-md px-2.5 py-2 text-left hover:bg-accent ${choice.chosen ? "bg-accent" : ""}`}>
              <span className={`text-sm font-semibold ${choice.chosen ? "text-primary" : ""}`}>{choice.label}</span>
              <span className="text-xs text-muted-foreground">{choice.note}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// A toolbar button for a feature that hasn't arrived yet: shown, but disabled.
function ComingSoon({ label, paths }: { label: string; paths: readonly string[] }) {
  return (
    <button type="button" disabled aria-label={label} title={`${label} · coming in a later update`} className="flex size-8 items-center justify-center rounded-md text-muted-foreground opacity-40">
      <MarkIcon paths={paths} size={18} />
    </button>
  );
}

// Closes a panel when the owner clicks or moves the focus anywhere outside the box that holds it.
function useCloseOnOutside(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onOutside = (event: Event) => box.current?.contains(event.target as Node) || close();
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("focusin", onOutside);
    };
  }, [open, close]);
  return box;
}

function SlashMenu({ matches, onPick }: { matches: SlashCommand[]; onPick: (command: SlashCommand) => void }) {
  if (matches.length === 0) return <p className="px-1 text-sm text-muted-foreground">No matching command</p>;
  return (
    <div role="listbox" aria-label="Commands" className="flex flex-col border-b border-border pb-2">
      {matches.map((match) => (
        <button key={match.name} type="button" role="option" aria-selected={false} onClick={() => onPick(match)} className="flex items-baseline gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent">
          <span className="font-mono font-semibold">/{match.name}</span>
          <span className="text-muted-foreground">{match.hint}</span>
        </button>
      ))}
    </div>
  );
}

function screenHref(screen: SlashScreen, botId: string): string {
  if (screen === "memory") return memoryHref(botId);
  if (screen === "notes") return notesHref(botId);
  return "#/usage";
}

// Sizes the box to its text, wrapped lines included, up to the CSS max height, past which it scrolls.
function useAutoGrow(text: string) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [text]);
  return box;
}
