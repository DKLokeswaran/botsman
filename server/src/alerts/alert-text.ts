import { ALERT_TEXT_LIMITS, type Approval } from "@botsman/protocol";

// A notification's two lines.
export type AlertText = { title: string; body: string };

// The names an approval's alert is worded with. `routine` is the routine that asked, when a routine run asked and the
// routine still exists.
export type ApprovalNames = { bot: string; routine: string | undefined };

// An approval says who asks and what for, in the approval's short description. The full command stays in the app.
export function approvalText(approval: Approval, names: ApprovalNames): AlertText {
  const asker = names.routine === undefined ? names.bot : `${names.routine} (${names.bot})`;
  const title = approval.memoryEdit === null ? `${asker} needs your approval` : `${asker} wants to change its memory`;
  return alertText(title, approval.description);
}

// A chat reply that stopped with an error, with the error the chat shows.
export function replyFailureText(botName: string, failure: { reason: string; detail: string | null }): AlertText {
  return alertText(`${botName} couldn't reply`, failure.detail ?? failure.reason);
}

export function routineFailureText(routineName: string, error: string): AlertText {
  return alertText(`${routineName} failed`, error);
}

// Text for a notification: on one line, without the markdown marks that start a line, and cut to the protocol's limits.
// A routine's result is worded with it directly, titled with the routine and opening with the start of what it posted.
export function alertText(title: string, body: string): AlertText {
  return { title: shorten(title, ALERT_TEXT_LIMITS.title), body: shorten(plainLine(body), ALERT_TEXT_LIMITS.body) };
}

function plainLine(text: string): string {
  return text.replace(/^[ \t]*(#{1,6}|>|[-*+])[ \t]+/gm, "").replace(/\s+/g, " ").trim();
}

// Cuts text that is over the limit, without leaving half of a character such as an emoji before the "…".
function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…`;
}
