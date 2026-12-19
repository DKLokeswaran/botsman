import { API, AlertsClientMessage, type AlertsServerMessage, SERVER_STREAM } from "@botsman/protocol";
import { compile } from "@earendil-works/pi-schema";
import type { FastifyInstance } from "fastify";
import { socketToken } from "../auth/socket-token.ts";
import type { WebSocket } from "ws";
import { ALERTS_STREAM, type Services } from "../services.ts";
import { parseMessage, watchSession } from "./socket-messages.ts";

const checkMessage = compile(AlertsClientMessage);

// The small alerts stream for background connections: the tray on Windows and the foreground service on Android.
// After a reconnect it replays missed alerts. When it can't, it sends `reset` and then an alert for each approval that
// still waits. Either way an approval settled in the meantime raises no alert.
export function registerAlertsSocket(app: FastifyInstance, services: Services): void {
  app.get(API.alertsSocket, { websocket: true, config: { public: true } }, (raw, request) => {
    const socket = raw as unknown as WebSocket;
    let unsubscribe: (() => void)[] = [];
    let stopSessionCheck: (() => void) | undefined;
    const send = (message: AlertsServerMessage) => socket.readyState === socket.OPEN && socket.send(JSON.stringify(message));
    const stop = () => {
      for (const end of unsubscribe) end();
      unsubscribe = [];
      stopSessionCheck?.();
    };
    socket.on("close", stop);
    socket.on("message", (data) => {
      const message = parseMessage(checkMessage, String(data));
      if (message === undefined) return send({ type: "error", error: "bad_request", message: "Unknown message" });
      if (message.type === "ping") return send({ type: "pong" });
      const sessionId = sessionOf(services, socketToken(request, message.token));
      if (sessionId === undefined) {
        send({ type: "error", error: "unauthorized", message: "Access token is not valid" });
        return socket.close(4001, "unauthorized");
      }
      stop();
      // A revoked device loses its alerts within a minute, as on the main socket.
      stopSessionCheck = watchSession(services, sessionId, () => {
        send({ type: "error", error: "unauthorized", message: "Signed out" });
        socket.close(4001, "unauthorized");
      });
      const { alerts, approvalAlerts, hub } = services;
      const seq = alerts.currentSeq(ALERTS_STREAM);
      const sendWaiting = () => send({ type: "waiting", approvalIds: approvalAlerts.waitingIds() });
      const missed = alerts.since(ALERTS_STREAM, message.epoch, message.seq);
      if (missed === undefined) send({ type: "reset", epoch: alerts.epoch, seq });
      const due = missed?.filter((item) => approvalAlerts.isDue(item.event)) ?? approvalAlerts.waiting().map((event) => ({ seq, event }));
      for (const item of due) send({ type: "alert", epoch: alerts.epoch, seq: item.seq, alert: item.event });
      sendWaiting();
      // Tells the app it is connected and caught up, which a stream with nothing missed would otherwise never say.
      send({ type: "ready" });
      unsubscribe = [
        alerts.subscribe(ALERTS_STREAM, (item) => send({ type: "alert", epoch: alerts.epoch, seq: item.seq, alert: item.event })),
        hub.subscribe(SERVER_STREAM, ({ event }) => event.type === "approval" && event.approval.status !== "pending" && sendWaiting()),
      ];
    });
  });
}

// An access token, or an alerts token from a background connection.
function sessionOf(services: Services, token: string): string | undefined {
  for (const verify of [(value: string) => services.auth.verifyAccess(value), (value: string) => services.auth.verifyAlertsToken(value)]) {
    try {
      return verify(token);
    } catch {
      // Try the next kind of token.
    }
  }
  return undefined;
}
