import type { Approval, ApprovalAnswer } from "@botsman/protocol";
import { useMemo } from "react";
import { formatCountdown } from "../format.ts";
import { memoryEditView } from "../memory-diff.ts";
import { useBotsmanClient } from "./client-context.tsx";
import { allowLaterLabel, approvalRoutine, approvalSourceLine } from "../routines-view.ts";
import { useBot, useServerState } from "./use-server-state.ts";
import { useAction } from "./use-action.ts";
import { useNow } from "./use-now.ts";

// An approval's card: the time left to answer, and answering it. A routine run's approval names the routine, and its
// lasting answer covers the routine's later runs.
export function useApprovalCard(approval: Approval) {
  const client = useBotsmanClient();
  const answer = useAction((decision: ApprovalAnswer["decision"]) => client.answerApproval(approval.id, decision));
  const source = approvalSourceLine(approval, useServerState().routines);
  return { countdown: formatCountdown(approval.expiresAt, useNow()), answer, source, allowLater: allowLaterLabel(approval) };
}

// A memory edit's card: the approval's, with what the edit changes. The change is worked out once, not on every second
// of the countdown.
export function useMemoryEditCard(approval: Approval) {
  const card = useApprovalCard(approval);
  const botName = useBot(approval.botId)?.name ?? "The bot";
  const routineName = approvalRoutine(approval, useServerState().routines)?.name;
  const origin = routineName === undefined ? undefined : `the routine ${routineName}`;
  const view = useMemo(() => memoryEditView(approval, botName, origin), [approval, botName, origin]);
  return { ...card, ...view };
}
