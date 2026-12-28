import { type Alert, ALERTS_CONNECTION, type AlertsServerMessage } from "@botsman/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlertNotifications, AlertsConnection, type SocketLike } from "../src/index.ts";

const alert = (refId: string, kind: Alert["kind"] = "approval"): Alert => ({ id: refId, kind, botId: "b1", refId, title: "Scout needs your approval", body: "Read a file", createdAt: 1 });

describe("alerts connection", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("passes on alerts after the first catch-up, and the approvals that still wait", async () => {
    const socket: SocketLike = { send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null };
    const heard: unknown[] = [];
    const connection = new AlertsConnection({
      url: "ws://test",
      createSocket: () => socket,
      token: async () => "token",
      onAlert: (item) => heard.push(item.refId),
      onWaiting: (approvalIds) => heard.push(approvalIds),
    });
    connection.start();
    await vi.advanceTimersByTimeAsync(0);
    const receive = (message: AlertsServerMessage) => socket.onmessage?.({ data: JSON.stringify(message) });
    receive({ type: "reset", epoch: "e", seq: 0 });
    receive({ type: "alert", epoch: "e", seq: 0, alert: alert("a0") });
    receive({ type: "waiting", approvalIds: ["a0"] });
    receive({ type: "ready" });
    receive({ type: "alert", epoch: "e", seq: 1, alert: alert("a1") });
    receive({ type: "waiting", approvalIds: ["a0", "a1"] });
    connection.stop();
    // What already waited at the first connect is on the app's own screens, so only the later alert is passed on.
    expect(heard).toEqual([["a0"], "a1", ["a0", "a1"]]);
  });

  it("passes on what it missed after a drop, even one before the first catch-up finished", async () => {
    const sockets: SocketLike[] = [];
    const hellos: string[] = [];
    const heard: string[] = [];
    const record = (data: string) => {
      const message = JSON.parse(data) as { type: string; epoch?: string; seq?: number };
      if (message.type === "hello") hellos.push(`${message.epoch}:${message.seq}`);
    };
    const connection = new AlertsConnection({
      url: "ws://test",
      createSocket: () => (sockets.push({ send: record, close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null }), sockets.at(-1)!),
      token: async () => "token",
      onAlert: (item) => heard.push(item.refId),
      onWaiting: () => {},
    });
    const receive = (message: AlertsServerMessage) => sockets.at(-1)!.onmessage?.({ data: JSON.stringify(message) });
    const open = () => sockets.at(-1)!.onopen?.({});
    // Closes the socket and waits out the first retry delay, so exactly one new socket opens.
    const drop = async () => {
      sockets.at(-1)!.onclose?.({});
      await vi.advanceTimersByTimeAsync(ALERTS_CONNECTION.firstRetryMs);
      open();
    };
    connection.start();
    await vi.advanceTimersByTimeAsync(0);
    open();
    receive({ type: "reset", epoch: "e", seq: 0 });
    receive({ type: "alert", epoch: "e", seq: 0, alert: alert("a0") });
    await drop();
    receive({ type: "alert", epoch: "e", seq: 1, alert: alert("a1") });
    receive({ type: "ready" });
    await drop();
    receive({ type: "reset", epoch: "f", seq: 0 });
    receive({ type: "alert", epoch: "f", seq: 0, alert: alert("a2") });
    receive({ type: "ready" });
    connection.stop();
    expect(sockets).toHaveLength(3);
    expect(hellos).toEqual([":0", "e:0", "e:1"]);
    expect(heard).toEqual(["a1", "a2"]);
  });
});

describe("alert notifications", () => {
  // Posts alerts and records which notifications are showing.
  function posting() {
    const posted = new AlertNotifications();
    const shown: string[] = [];
    const closed: string[] = [];
    const post = (item: Alert) => posted.post(item, () => (shown.push(item.refId), () => void closed.push(item.refId)));
    return { posted, shown, closed, post };
  }

  it("closes only the approvals that no longer wait", () => {
    const { posted, closed, post } = posting();
    post(alert("a1"));
    post(alert("a2"));
    post(alert("f1", "failure"));
    posted.closeSettled(["a2"]);
    expect(closed).toEqual(["a1"]);
    posted.closeAll();
    expect(closed).toEqual(["a1", "a2"]);
  });

  it("notifies once for an approval the server sends again", () => {
    const { shown, post } = posting();
    post(alert("a1"));
    post(alert("a1"));
    expect(shown).toEqual(["a1"]);
  });

  it("notifies for every alert of another kind", () => {
    const { shown, post } = posting();
    post(alert("b1", "failure"));
    post(alert("b1", "failure"));
    expect(shown).toEqual(["b1", "b1"]);
  });
});
