import { arr, bool, int, lit, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-schema";
import { API } from "./api-paths.ts";

// Alert kinds from the PRD. Memory edits are approvals, so they alert as `approval`. A failed chat reply alerts as
// `failure` and a failed routine run as `routine_failure`.
export const AlertKinds = ["approval", "question", "routine_result", "failure", "routine_failure", "channel_mention"] as const;

export type AlertKind = (typeof AlertKinds)[number];

// Which alert kinds the owner wants, for every device. A kind that is off never reaches the alerts stream.
export const AlertSettings = obj({
  approval: bool(),
  question: bool(),
  routine_result: bool(),
  failure: bool(),
  routine_failure: bool(),
  channel_mention: bool(),
});
export type AlertSettings = Static<typeof AlertSettings>;

export const AlertSettingsUpdate = obj({
  approval: opt(bool()),
  question: opt(bool()),
  routine_result: opt(bool()),
  failure: opt(bool()),
  routine_failure: opt(bool()),
  channel_mention: opt(bool()),
});
export type AlertSettingsUpdate = Static<typeof AlertSettingsUpdate>;

// The longest title and body an alert carries. The server shortens longer text, so a notification stays a line or two.
export const ALERT_TEXT_LIMITS = { title: 120, body: 200 } as const;

// An alert carries its notification's text, worded by the server, so every app shows the same words.
export const Alert = obj({
  id: str(),
  kind: oneOf(AlertKinds),
  botId: str(),
  refId: str(),
  title: str({ maxLength: ALERT_TEXT_LIMITS.title }),
  body: str({ maxLength: ALERT_TEXT_LIMITS.body }),
  createdAt: int(),
});
export type Alert = Static<typeof Alert>;

// Messages on the alerts stream, which background connections hold while the apps are closed. `waiting` lists every
// approval that still waits for the owner. It comes on each connect, before `ready`, and whenever an approval is
// settled, and an app takes down its notification for any approval the list leaves out.
export const AlertsClientMessage = union([
  obj({ type: lit("hello"), token: str(), epoch: str(), seq: int({ minimum: 0 }) }),
  obj({ type: lit("ping") }),
]);
export type AlertsClientMessage = Static<typeof AlertsClientMessage>;

export const AlertsServerMessage = union([
  obj({ type: lit("alert"), epoch: str(), seq: int(), alert: Alert }),
  obj({ type: lit("reset"), epoch: str(), seq: int() }),
  obj({ type: lit("waiting"), approvalIds: arr(str()) }),
  obj({ type: lit("ready") }),
  obj({ type: lit("pong") }),
  obj({ type: lit("error"), error: str(), message: str() }),
]);
export type AlertsServerMessage = Static<typeof AlertsServerMessage>;

// How every app holds the alerts stream: a JSON ping on a timer, the socket counted as lost when no pong comes back in
// time, and a retry delay that doubles from the first to the longest. The Windows and Android connections get these
// generated.
export const ALERTS_CONNECTION = {
  path: API.alertsSocket,
  pingEveryMs: 25_000,
  pongWithinMs: 10_000,
  firstRetryMs: 1_000,
  longestRetryMs: 30_000,
} as const;
