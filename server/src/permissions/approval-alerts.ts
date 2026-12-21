import type { Alert, Approval } from "@botsman/protocol";
import type { ApprovalStore } from "./approval-store.ts";

// The alert for an approval. It carries the approval's own id, so sending it again never counts as a new alert.
export function approvalAlert(approval: Approval): Alert {
  return { id: approval.id, kind: "approval", botId: approval.botId, refId: approval.id, createdAt: approval.createdAt };
}

// Tells the alerts stream which approvals still wait for the owner, so a device that was away catches up with those
// and not with ones already settled.
export class ApprovalAlerts {
  readonly #store: ApprovalStore;
  readonly #alertsOnSince: () => number | undefined;
  readonly #now: () => number;

  // `alertsOnSince` says when the owner last turned approval alerts on, or undefined while they are off.
  constructor(store: ApprovalStore, alertsOnSince: () => number | undefined, now: () => number = Date.now) {
    this.#store = store;
    this.#alertsOnSince = alertsOnSince;
    this.#now = now;
  }

  waitingIds(): string[] {
    return this.#store.pendingIds();
  }

  // An alert for each approval that still waits, oldest first. An approval past its wait is about to expire, so it
  // raises none. Neither does one that came while the owner had approval alerts off, nor any while they are off.
  waiting(): Alert[] {
    const since = this.#alertsOnSince();
    if (since === undefined) return [];
    const approvals = this.waitingIds().map((id) => this.#store.get(id));
    const due = approvals.filter((approval) => approval.createdAt >= since && approval.expiresAt > this.#now());
    return due.sort((a, b) => a.createdAt - b.createdAt).map(approvalAlert);
  }

  // Whether a missed alert should still reach a device: an approval's only while it waits, and any other kind always.
  isDue(alert: Alert): boolean {
    return alert.kind !== "approval" || this.#store.find(alert.refId)?.status === "pending";
  }
}
