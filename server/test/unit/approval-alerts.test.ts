import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalAlerts, approvalAlert } from "../../src/permissions/approval-alerts.ts";
import { ApprovalStore } from "../../src/permissions/approval-store.ts";
import { type Database, openDatabase } from "../../src/store/database.ts";

const WAIT_MS = 60_000;
const NAMES = { bot: "Scout", routine: undefined };

describe("approval alerts", () => {
  let db: Database;
  let now: number;
  let wanted: boolean;
  let alertsOnAtCreate: boolean;
  let store: ApprovalStore;
  let approvalAlerts: ApprovalAlerts;

  beforeEach(() => {
    db = openDatabase(":memory:");
    now = 1_000;
    wanted = true;
    alertsOnAtCreate = true;
    store = new ApprovalStore(db, () => now, () => alertsOnAtCreate);
    approvalAlerts = new ApprovalAlerts(store, () => wanted, () => NAMES, () => now);
  });
  afterEach(() => db.close());

  const ask = (callId: string) =>
    store.create({ botId: "b1", conversation: "c1", callId, toolName: "read", args: {}, reason: "", description: "Read a file", command: "", memoryEdit: null, waitMs: WAIT_MS });

  it("lists only the approvals that still wait, oldest first", () => {
    const first = ask("1");
    now += 1;
    const settled = ask("2");
    now += 1;
    const last = ask("3");
    store.settle(settled.id, { status: "denied", decision: "deny" });
    expect(approvalAlerts.waiting()).toEqual([approvalAlert(first, NAMES), approvalAlert(last, NAMES)]);
    expect(approvalAlerts.waitingIds().sort()).toEqual([first.id, last.id].sort());
  });

  it("raises no alert again for an approval past its wait, or while the owner has approval alerts off", () => {
    ask("1");
    wanted = false;
    expect(approvalAlerts.waiting()).toEqual([]);
    wanted = true;
    now += WAIT_MS;
    expect(approvalAlerts.waiting()).toEqual([]);
  });

  it("raises no alert again for an approval that came while approval alerts were off", () => {
    alertsOnAtCreate = false;
    ask("1");
    alertsOnAtCreate = true;
    const alerted = ask("2");
    expect(approvalAlerts.waiting()).toEqual([approvalAlert(alerted, NAMES)]);
  });

  it("drops a missed alert once its approval is settled, and keeps every other kind", () => {
    const approval = ask("1");
    const missed = approvalAlert(approval, NAMES);
    expect(approvalAlerts.isDue(missed)).toBe(true);
    store.settle(approval.id, { status: "expired", decision: null });
    expect(approvalAlerts.isDue(missed)).toBe(false);
    expect(approvalAlerts.isDue({ ...missed, kind: "failure" })).toBe(true);
  });

  it("words the alert with the bot and the approval's short description", () => {
    expect(approvalAlert(ask("1"), NAMES)).toMatchObject({ title: "Scout needs your approval", body: "Read a file" });
  });
});
