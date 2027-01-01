import { type ChatController, type ChatItem, messageTime, queuedNote, type RunItem, type RunStep, runFooter, showsWorking, type ToolLine, toolVerb, workLabel } from "@botsman/client-core";

type WorkStep = Extract<RunStep, { kind: "work" }>;
import { useAction, useCopied, useRoutineFailure } from "@botsman/client-core/react";
import type { ReactNode } from "react";
import { routineRunsHref } from "../use-route.ts";
import { ApprovalCard } from "./approval-card.tsx";
import { Markdown } from "./markdown.tsx";
import { Button } from "./ui/button.tsx";

type ItemOf<Kind extends ChatItem["kind"]> = Extract<ChatItem, { kind: Kind }>;

// Draws one item of a chat.
// Draws one item of a chat. `focused` marks the message the chat was opened at, such as a routine result opened from
// its history.
export function ChatItemView({ item, chat, botName, focused = false }: { item: ChatItem; chat: ChatController; botName: string; focused?: boolean }) {
  if (item.kind === "user") return <OwnerMessage text={item.text} note={messageTime(item.at)} />;
  if (item.kind === "queued") return <OwnerMessage text={item.text} note={queuedNote(item.mode)} muted />;
  if (item.kind === "pending") return <PendingMessage item={item} chat={chat} />;
  if (item.kind === "failure") return <Failure text={item.text} chat={chat} />;
  return <BotItem item={item} chat={chat} botName={botName} focused={focused} />;
}

// What the bot and its routines put in the chat, and notices.
function BotItem({ item, chat, botName, focused }: { item: ItemOf<"run" | "routine" | "routine_approval" | "notice">; chat: ChatController; botName: string; focused: boolean }) {
  if (item.kind === "run") return <Run item={item} botName={botName} />;
  if (item.kind === "routine") return <RoutineItem item={item} chat={chat} botName={botName} focused={focused} />;
  if (item.kind === "routine_approval") return <ApprovalCard approvalId={item.approvalId} />;
  return <p className="text-center text-xs text-muted-foreground">{item.text}</p>;
}

function OwnerMessage({ text, note, muted = false }: { text: string; note?: string | undefined; muted?: boolean }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <div className={`max-w-[85%] rounded-lg border border-border bg-card px-4 py-2.5 whitespace-pre-wrap ${muted ? "opacity-60" : ""}`}>{text}</div>
      {note === undefined ? null : <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}

const CARD_ACTION = "rounded-md px-1.5 py-0.5 font-semibold hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50";

// What a routine run posted: its result, or its error when it failed.
function RoutineItem({ item, chat, botName, focused }: { item: ItemOf<"routine">; chat: ChatController; botName: string; focused: boolean }) {
  if (item.failed) return <RoutineFailure item={item} chat={chat} botName={botName} focused={focused} />;
  return (
    <RoutineCard item={item} chat={chat} botName={botName} border={focused ? "border-primary" : "border-border"}>
      <Markdown text={item.text} />
    </RoutineCard>
  );
}

// A failed run's card: the error, folded while it is long, and Run again.
function RoutineFailure({ item, chat, botName, focused }: { item: ItemOf<"routine">; chat: ChatController; botName: string; focused: boolean }) {
  const { error, foldLabel, toggleFold, runAgain, showsRunAgain, canRunAgain } = useRoutineFailure(item.routineId, item.text);
  const runAgainButton = showsRunAgain ? (
    <button type="button" className={CARD_ACTION} disabled={!canRunAgain} onClick={() => void runAgain.run()}>
      Run again
    </button>
  ) : null;
  return (
    <RoutineCard item={item} chat={chat} botName={botName} border={focused ? "border-primary" : "border-destructive"} action={runAgainButton}>
      <p className="text-sm break-words whitespace-pre-wrap text-destructive">{error}</p>
      {foldLabel === undefined ? null : (
        <button type="button" className={`-ml-1.5 self-start text-xs text-muted-foreground ${CARD_ACTION}`} onClick={toggleFold}>
          {foldLabel}
        </button>
      )}
      {runAgain.error === undefined ? null : <p className="text-xs text-destructive">{runAgain.error}</p>}
    </RoutineCard>
  );
}

// The card around a routine's post: the routine's name, which opens its history, how long the run took and what it
// cost, and Reply and Copy. Reply quotes the post in the next message.
function RoutineCard({ item, chat, botName, border, action, children }: { item: ItemOf<"routine">; chat: ChatController; botName: string; border: string; action?: ReactNode; children: ReactNode }) {
  const { label: copyLabel, copy } = useCopied((text) => navigator.clipboard.writeText(text));
  return (
    <article id={`message-${item.id}`} className={`flex scroll-mt-6 flex-col gap-2 rounded-lg border bg-card p-4 ${border}`}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-sm font-bold whitespace-nowrap uppercase">{botName}</span>
        <a href={routineRunsHref(item.routineId)} className="text-xs font-semibold text-primary hover:underline">
          Routine · {item.name}
        </a>
        <span className="text-xs whitespace-nowrap text-muted-foreground">{messageTime(item.at)}</span>
        {item.failed ? <span className="text-xs font-semibold text-destructive">Failed</span> : null}
      </div>
      {children}
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        {item.stats === undefined ? null : <span className="mr-2">{item.stats}</span>}
        <button type="button" className={CARD_ACTION} onClick={() => chat.replyTo.set(item)}>
          Reply
        </button>
        <button type="button" className={CARD_ACTION} onClick={() => void copy(item.text)}>
          {copyLabel}
        </button>
        {action}
      </div>
    </article>
  );
}

// A reply that failed, with a way to ask the model again.
function Failure({ text, chat }: { text: string; chat: ChatController }) {
  const retry = useAction(() => chat.retryReply());
  return (
    <div className="flex flex-col gap-2 rounded-md border border-destructive p-3 text-sm text-destructive">
      <p>{text}</p>
      {retry.error === undefined ? null : <p className="text-xs">{retry.error}</p>}
      <Button variant="text" className="self-start px-2 py-0.5 text-xs" disabled={retry.busy} onClick={() => void retry.run()}>
        Retry
      </Button>
    </div>
  );
}

function PendingMessage({ item, chat }: { item: ItemOf<"pending">; chat: ChatController }) {
  if (item.failed === undefined) return <OwnerMessage text={item.text} note="Sending…" muted />;
  return (
    <div className="flex flex-col items-end gap-1">
      <OwnerMessage text={item.text} muted />
      <div className="flex items-center gap-2 text-xs text-destructive">
        <span>{item.failed}</span>
        <Button variant="text" className="px-2 py-0.5 text-xs" onClick={() => void chat.retry(item.id)}>
          Retry
        </Button>
        <Button variant="text" className="px-2 py-0.5 text-xs" onClick={() => chat.discard(item.id)}>
          Discard
        </Button>
      </div>
    </div>
  );
}

// One run: the bot's replies in order, with the thinking and tool calls between them folded away, and the run's
// total cost at the end. An approval stays in view, outside its fold.
function Run({ item, botName }: { item: RunItem; botName: string }) {
  return (
    <article className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <span className="font-display text-sm font-bold uppercase">{botName}</span>
        <span className="text-xs text-muted-foreground">{messageTime(item.at)}</span>
      </div>
      {item.steps.map((step, index) =>
        step.kind === "text" ? <Markdown key={step.id} text={step.text} /> : <WorkFold key={step.id} step={step} live={item.working && index === item.steps.length - 1} />,
      )}
      {showsWorking(item) ? <p className="animate-pulse text-sm text-muted-foreground">Working…</p> : null}
      {item.error === null ? null : <p className="text-sm text-destructive">{item.error}</p>}
      <RunFooter item={item} />
    </article>
  );
}

// Under a finished run: its tokens and cost, and Copy for everything it said.
function RunFooter({ item }: { item: RunItem }) {
  const { label: copyLabel, copy } = useCopied((text) => navigator.clipboard.writeText(text));
  const footer = runFooter(item);
  if (footer === undefined) return null;
  const { usage, copyText } = footer;
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      {usage === undefined ? null : <span>{usage}</span>}
      {copyText === undefined ? null : (
        <button type="button" className="rounded-md px-1.5 py-0.5 font-semibold hover:bg-accent hover:text-foreground" onClick={() => void copy(copyText)}>
          {copyLabel}
        </button>
      )}
    </div>
  );
}

// Thinking and tool calls between two replies, folded into one line.
function WorkFold({ step, live }: { step: WorkStep; live: boolean }) {
  return (
    <>
      <details className="text-sm text-muted-foreground">
        <summary className={`cursor-pointer select-none ${live ? "animate-pulse" : ""}`}>{workLabel(step, live)}</summary>
        <div className="mt-2 flex flex-col gap-2 border-l border-border pl-3">
          {step.thinking === "" ? null : <p className="whitespace-pre-wrap">{step.thinking}</p>}
          {step.tools.map((tool) => (
            <ToolLineView key={tool.callId} tool={tool} />
          ))}
        </div>
      </details>
      {step.tools.flatMap((tool) => (tool.approvalId === undefined ? [] : [<ApprovalCard key={tool.approvalId} approvalId={tool.approvalId} />]))}
    </>
  );
}

// One tool call: a line that opens to its output.
function ToolLineView({ tool }: { tool: ToolLine }) {
  return (
    <details className="text-sm text-muted-foreground">
      <summary className={`cursor-pointer select-none ${tool.status === "failed" ? "text-destructive" : ""}`}>
        {toolVerb(tool.status)}: <span className="font-mono text-xs">{tool.summary}</span>
      </summary>
      {tool.output === "" ? null : <pre className="mt-1 max-h-64 overflow-auto rounded-md border border-border bg-card p-3 font-mono text-xs whitespace-pre-wrap">{tool.output}</pre>}
    </details>
  );
}
