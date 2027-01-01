import type { Bot, ChatController } from "@botsman/client-core";
import { useBot, useChat, useFocusMessage } from "@botsman/client-core/react";
import { useEffect, useRef } from "react";
import { Avatar } from "../components/avatar.tsx";
import { ChatItemView } from "../components/chat-items.tsx";
import { Composer } from "../components/composer.tsx";
import { Button } from "../components/ui/button.tsx";
import { botInfoHref } from "../use-route.ts";
import { useWindowFocus } from "../use-window-focus.ts";

// One bot's chat with the owner. `messageId` opens it at a message, such as a routine result.
export function ChatScreen({ botId, messageId }: { botId: string; messageId?: string | undefined }) {
  const bot = useBot(botId);
  const { chat, state, items, reconnecting, subtitle, problem } = useChat(botId, useWindowFocus());
  const focus = useFocusMessage(chat, messageId, items);
  const scroller = useStickToBottom(items, focus.found ? messageId : undefined);

  if (bot === undefined) return <p className="p-6 text-muted-foreground">This bot no longer exists.</p>;
  return (
    <section className="flex h-full min-w-0 flex-1 flex-col">
      <ChatHeader bot={bot} subtitle={subtitle} />
      {reconnecting ? (
        <p role="status" className="border-b border-border bg-card px-4 py-1.5 text-center text-xs text-primary">
          Reconnecting…
        </p>
      ) : null}
      <div ref={scroller} className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[var(--reading-width)] flex-col gap-5 px-4 py-6">
          <ChatTop chat={chat} hasEarlier={state.hasEarlier} loading={state.status === "loading"} missing={focus.missing} />
          {items.map((item) => (
            <ChatItemView key={item.id} item={item} chat={chat} botName={bot.name} focused={item.id === messageId} />
          ))}
          {state.live.compacting ? <p className="text-center text-xs text-muted-foreground">Compacting the chat…</p> : null}
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-[var(--reading-width)] flex-col gap-2 px-4 pb-4">
        {problem === undefined ? null : (
          <p role="status" className="flex items-center justify-between gap-3 rounded-md border border-primary px-3 py-2 text-sm">
            <span>{problem.text}</span>
            {problem.opensProviders ? (
              <a href="#/providers" className="shrink-0 font-semibold text-primary underline">
                Model providers
              </a>
            ) : null}
          </p>
        )}
        <Composer chat={chat} bot={bot} settings={state.settings} />
      </div>
    </section>
  );
}

// Above the messages: Show earlier messages, Loading, and why a message the chat was opened at isn't there.
function ChatTop({ chat, hasEarlier, loading, missing }: { chat: ChatController; hasEarlier: boolean; loading: boolean; missing: string | undefined }) {
  return (
    <>
      {hasEarlier ? (
        <Button variant="text" className="self-center" onClick={() => void chat.loadEarlier()}>
          Show earlier messages
        </Button>
      ) : null}
      {loading ? <p className="text-center text-sm text-muted-foreground">Loading…</p> : null}
      {missing === undefined ? null : <p className="text-center text-sm text-muted-foreground">{missing}</p>}
    </>
  );
}

// The bot's face and name, which open its info, over the model, cost, and context in use.
function ChatHeader({ bot, subtitle }: { bot: Bot; subtitle: string }) {
  return (
    <header className="relative flex items-center gap-3 border-b border-border px-4 py-3">
      <a href={botInfoHref(bot.id)} aria-label={`${bot.name} info`} className="rounded-md hover:opacity-80">
        <Avatar bot={bot} />
      </a>
      <div className="min-w-0">
        <a href={botInfoHref(bot.id)} className="block truncate font-display text-base font-bold uppercase hover:opacity-80">
          {bot.name}
        </a>
        <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
      </div>
    </header>
  );
}

// Keeps the newest message in view while the owner is at the bottom, and leaves their place alone when they
// have scrolled up to read. A focused message is scrolled to once it is shown, instead.
function useStickToBottom(content: unknown, focusedId: string | undefined) {
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    const onScroll = () => (atBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80);
    element.addEventListener("scroll", onScroll);
    return () => element.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (focusedId === undefined) return;
    atBottom.current = false;
    document.getElementById(`message-${focusedId}`)?.scrollIntoView({ block: "start" });
  }, [focusedId]);
  useEffect(() => {
    const element = scroller.current;
    if (element !== null && atBottom.current) element.scrollTop = element.scrollHeight;
  }, [content]);
  return scroller;
}
