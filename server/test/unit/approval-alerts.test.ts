import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApprovalAlerts, approvalAlert } from "../../src/permissions/approval-alerts.ts";
import { ApprovalStore } from "../../src/permissions/approval-store.ts";
import { type Database, openDatabase } from "../../src/store/database.ts";

const WAIT_MS = 60_000;

describe("approval alerts", () => {
  let db: Database;
  let now: number;
  let wanted: boolean;
  let store: ApprovalStore;
  let approvalAlerts: ApprovalAlerts;

  beforeEach(() => {
    db = openDatabase(":memory:");
    now = 1_000;
    wanted = true;
    store = new ApprovalStore(db, () => now);
    approvalAlerts = new ApprovalAlerts(store, () => wanted, () => now);
  });
  afterEach(() => db.close());

  // An approval that raised an alert when it came, as approvals do while approval alerts are on.
  const ask = (callId: string) => {
    const approval = store.create({ botId: "b1", conversation: "c1", callId, toolName: "read", args: {}, reason: "", description: "", command: "", memoryEdit: null, waitMs: WAIT_MS });
    store.markAlerted(approval.id);
    return approval;
  };

  it("lists only the approvals that still wait, oldest first", () => {
    const first = ask("1");
    now += 1;
    const settled = ask("2");
    now += 1;
    const last = ask("3");
    store.settle(settled.id, { status: "denied", decision: "deny" });
    expect(approvalAlerts.waiting()).toEqual([approvalAlert(first), approvalAlert(last)]);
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

  it("raises no alert again for an approval that raised none when it came", () => {
    store.create({ botId: "b1", conversation: "c1", callId: "1", toolName: "read", args: {}, reason: "", description: "", command: "", memoryEdit: null, waitMs: WAIT_MS });
    const alerted = ask("2");
    expect(approvalAlerts.waiting()).toEqual([approvalAlert(alerted)]);
  });

  it("drops a missed alert once its approval is settled, and keeps every other kind", () => {
    const approval = ask("1");
    const missed = approvalAlert(approval);
    expect(approvalAlerts.isDue(missed)).toBe(true);
    store.settle(approval.id, { status: "expired", decision: null });
    expect(approvalAlerts.isDue(missed)).toBe(false);
    expect(approvalAlerts.isDue({ ...missed, kind: "failure" })).toBe(true);
  });
});
