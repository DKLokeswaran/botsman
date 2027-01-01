import { type ChatController, type ChatItem, messageTime, queuedNote, type RunItem, type RunStep, runFooter, showsWorking, type ToolLine, toolVerb, workLabel } from "@botsman/client-core";

type WorkStep = Extract<RunStep, { kind: "work" }>;
import { useAction, useCopied, useRoutineFailure } from "@botsman/client-core/react";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../theme";
import { Button } from "../ui/button";
import { ApprovalCard } from "./approval-card";
import { Markdown } from "./markdown";

type ItemOf<Kind extends ChatItem["kind"]> = Extract<ChatItem, { kind: Kind }>;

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
  const { colors } = useTheme();
  if (item.kind === "run") return <Run item={item} botName={botName} />;
  if (item.kind === "routine") return <RoutineItem item={item} chat={chat} botName={botName} focused={focused} />;
  if (item.kind === "routine_approval") return <ApprovalCard approvalId={item.approvalId} />;
  return <Text style={[styles.notice, { color: colors.mutedForeground }]}>{item.text}</Text>;
}

// What a routine run posted: its result, or its error when it failed.
function RoutineItem({ item, chat, botName, focused }: { item: ItemOf<"routine">; chat: ChatController; botName: string; focused: boolean }) {
  const { colors } = useTheme();
  if (item.failed) return <RoutineFailure item={item} chat={chat} botName={botName} focused={focused} />;
  return (
    <RoutineCard item={item} chat={chat} botName={botName} borderColor={focused ? colors.primary : colors.border}>
      <Markdown text={item.text} streaming={false} />
    </RoutineCard>
  );
}

// A failed run's card: the error, folded while it is long, and Run again.
function RoutineFailure({ item, chat, botName, focused }: { item: ItemOf<"routine">; chat: ChatController; botName: string; focused: boolean }) {
  const { colors } = useTheme();
  const { error, foldLabel, toggleFold, runAgain, showsRunAgain, canRunAgain } = useRoutineFailure(item.routineId, item.text);
  const runAgainButton = showsRunAgain ? <CardAction label="Run again" disabled={!canRunAgain} onPress={() => void runAgain.run()} /> : null;
  return (
    <RoutineCard item={item} chat={chat} botName={botName} borderColor={focused ? colors.primary : colors.destructive} action={runAgainButton}>
      <Text selectable style={[styles.failureText, { color: colors.destructive }]}>
        {error}
      </Text>
      {foldLabel === undefined ? null : <CardAction label={foldLabel} onPress={toggleFold} />}
      {runAgain.error === undefined ? null : <Text style={[styles.small, { color: colors.destructive }]}>{runAgain.error}</Text>}
    </RoutineCard>
  );
}

// The card around a routine's post: the routine's name, which opens its history, how long the run took and what it
// cost, and Reply and Copy. Reply quotes the post in the next message.
function RoutineCard({ item, chat, botName, borderColor, action, children }: { item: ItemOf<"routine">; chat: ChatController; botName: string; borderColor: string; action?: ReactNode; children: ReactNode }) {
  const { colors } = useTheme();
  const { label: copyLabel, copy } = useCopied(Clipboard.setStringAsync);
  return (
    <View style={[styles.routine, { backgroundColor: colors.card, borderColor }]}>
      <View style={styles.nameLine}>
        <Text style={[styles.name, { color: colors.foreground }]}>{botName.toUpperCase()}</Text>
        <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/routine-runs/[routineId]", params: { routineId: item.routineId } })} hitSlop={8} style={styles.shrink}>
          <Text style={[styles.small, styles.copy, { color: colors.primary }]}>Routine · {item.name}</Text>
        </Pressable>
        <Text style={[styles.small, { color: colors.mutedForeground }]}>{messageTime(item.at)}</Text>
        {item.failed ? <Text style={[styles.small, styles.copy, { color: colors.destructive }]}>Failed</Text> : null}
      </View>
      {children}
      <View style={styles.footer}>
        {item.stats === undefined ? null : <Text style={[styles.small, { color: colors.mutedForeground }]}>{item.stats}</Text>}
        <CardAction label="Reply" onPress={() => chat.replyTo.set(item)} />
        <CardAction label={copyLabel} onPress={() => void copy(item.text)} />
        {action}
      </View>
    </View>
  );
}

// A small text button on a routine's card.
function CardAction({ label, disabled = false, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={8} style={[styles.action, { opacity: disabled ? 0.5 : 1 }]}>
      <Text style={[styles.small, styles.copy, { color: colors.mutedForeground }]}>{label}</Text>
    </Pressable>
  );
}

function OwnerMessage({ text, note, muted = false }: { text: string; note?: string | undefined; muted?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.owner}>
      <View style={[styles.bubble, { backgroundColor: colors.card, borderColor: colors.border, opacity: muted ? 0.6 : 1 }]}>
        <Text selectable style={[styles.body, { color: colors.foreground }]}>
          {text}
        </Text>
      </View>
      {note === undefined ? null : <Text style={[styles.small, { color: colors.mutedForeground }]}>{note}</Text>}
    </View>
  );
}

// A reply that failed, with a way to ask the model again.
function Failure({ text, chat }: { text: string; chat: ChatController }) {
  const { colors } = useTheme();
  const retry = useAction(() => chat.retryReply());
  return (
    <View style={[styles.failure, { borderColor: colors.destructive }]}>
      <Text style={[styles.failureText, { color: colors.destructive }]}>{text}</Text>
      {retry.error === undefined ? null : <Text style={[styles.small, { color: colors.destructive }]}>{retry.error}</Text>}
      <View style={styles.row}>
        <Button label="Retry" variant="text" disabled={retry.busy} onPress={() => void retry.run()} />
      </View>
    </View>
  );
}

function PendingMessage({ item, chat }: { item: ItemOf<"pending">; chat: ChatController }) {
  const { colors } = useTheme();
  if (item.failed === undefined) return <OwnerMessage text={item.text} note="Sending…" muted />;
  return (
    <View style={styles.owner}>
      <OwnerMessage text={item.text} muted />
      <Text style={[styles.small, { color: colors.destructive }]}>{item.failed}</Text>
      <View style={styles.row}>
        <Button label="Retry" variant="text" onPress={() => void chat.retry(item.id)} />
        <Button label="Discard" variant="text" onPress={() => chat.discard(item.id)} />
      </View>
    </View>
  );
}

// One run: the bot's replies in order, with the thinking and tool calls between them folded away, and the run's
// total cost at the end. An approval stays in view, outside its fold.
function Run({ item, botName }: { item: RunItem; botName: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.reply}>
      <View style={styles.nameLine}>
        <Text style={[styles.name, { color: colors.foreground }]}>{botName.toUpperCase()}</Text>
        <Text style={[styles.small, { color: colors.mutedForeground }]}>{messageTime(item.at)}</Text>
      </View>
      {item.steps.map((step, index) =>
        step.kind === "text" ? (
          <Markdown key={step.id} text={step.text} streaming={item.working && index === item.steps.length - 1} />
        ) : (
          <WorkFold key={step.id} step={step} live={item.working && index === item.steps.length - 1} />
        ),
      )}
      {showsWorking(item) ? <Text style={[styles.body, { color: colors.mutedForeground }]}>Working…</Text> : null}
      {item.error === null ? null : <Text style={[styles.body, { color: colors.destructive }]}>{item.error}</Text>}
      <RunFooter item={item} />
    </View>
  );
}

// Under a finished run: its tokens and cost, and Copy for everything it said.
function RunFooter({ item }: { item: RunItem }) {
  const { colors } = useTheme();
  const { label: copyLabel, copy } = useCopied(Clipboard.setStringAsync);
  const footer = runFooter(item);
  if (footer === undefined) return null;
  const { usage, copyText } = footer;
  return (
    <View style={styles.footer}>
      {usage === undefined ? null : <Text style={[styles.small, { color: colors.mutedForeground }]}>{usage}</Text>}
      {copyText === undefined ? null : (
        <Pressable accessibilityRole="button" onPress={() => void copy(copyText)} hitSlop={8}>
          <Text style={[styles.small, styles.copy, { color: colors.mutedForeground }]}>{copyLabel}</Text>
        </Pressable>
      )}
    </View>
  );
}

// Thinking and tool calls between two replies, folded into one line.
function WorkFold({ step, live }: { step: WorkStep; live: boolean }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.tool}>
      <FoldHeader label={workLabel(step, live)} open={open} onToggle={() => setOpen(!open)} />
      {open ? (
        <View style={[styles.fold, { borderColor: colors.border }]}>
          {step.thinking === "" ? null : (
            <Text selectable style={[styles.thinkingText, { color: colors.mutedForeground }]}>
              {step.thinking}
            </Text>
          )}
          {step.tools.map((tool) => (
            <ToolLineView key={tool.callId} tool={tool} />
          ))}
        </View>
      ) : null}
      {step.tools.flatMap((tool) => (tool.approvalId === undefined ? [] : [<ApprovalCard key={tool.approvalId} approvalId={tool.approvalId} />]))}
    </View>
  );
}

// One tool call: a line that opens to its output.
function ToolLineView({ tool }: { tool: ToolLine }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <FoldHeader label={`${toolVerb(tool.status)}: ${tool.summary}`} open={open} onToggle={() => setOpen(!open)} failed={tool.status === "failed"} />
      {open && tool.output !== "" ? (
        <Text selectable style={[styles.output, { color: colors.mutedForeground, borderColor: colors.border, backgroundColor: colors.card }]}>
          {tool.output}
        </Text>
      ) : null}
    </View>
  );
}

// The line a fold shows, which opens and closes it on a tap.
function FoldHeader({ label, open, onToggle, failed = false }: { label: string; open: boolean; onToggle: () => void; failed?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} hitSlop={8}>
      <Text style={[styles.body, { color: failed ? colors.destructive : colors.mutedForeground }]}>
        {open ? "▾ " : "▸ "}
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  owner: { alignItems: "flex-end", gap: space[1] },
  bubble: { maxWidth: "88%", borderWidth: 1, borderRadius: radius.lg, paddingHorizontal: space[4], paddingVertical: space[3] },
  reply: { gap: space[2] },
  routine: { gap: space[2], borderWidth: 1, borderRadius: radius.lg, padding: space[4] },
  tool: { gap: space[2] },
  row: { flexDirection: "row", gap: space[2] },
  // A long routine name wraps, and the time moves to the next line when it no longer fits.
  nameLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", gap: space[2] },
  shrink: { flexShrink: 1 },
  name: { fontFamily: fontFamilies.display, fontSize: 13 },
  body: { fontFamily: fontFamilies.body, fontSize: 15, lineHeight: 23 },
  small: { fontFamily: fontFamilies.body, fontSize: 12 },
  notice: { fontFamily: fontFamilies.body, fontSize: 12, textAlign: "center" },
  failure: { borderWidth: 1, borderRadius: radius.md, padding: space[3], gap: space[2] },
  failureText: { fontFamily: fontFamilies.body, fontSize: 14 },
  footer: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space[3] },
  copy: { fontFamily: fontFamilies.bodySemiBold },
  action: { alignSelf: "flex-start" },
  fold: { borderLeftWidth: 1, paddingLeft: space[3], gap: space[2] },
  thinkingText: { fontFamily: fontFamilies.body, fontSize: 14, lineHeight: 21 },
  output: { fontFamily: fontFamilies.mono, fontSize: 12, borderWidth: 1, borderRadius: radius.md, padding: space[3], marginTop: space[1] },
});
