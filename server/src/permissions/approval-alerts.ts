import type { Alert, Approval } from "@botsman/protocol";
import { type ApprovalNames, approvalText } from "../alerts/alert-text.ts";
import type { ApprovalStore } from "./approval-store.ts";

// The alert for an approval. It carries the approval's own id, so sending it again never counts as a new alert.
export function approvalAlert(approval: Approval, names: ApprovalNames): Alert {
  return { id: approval.id, kind: "approval", botId: approval.botId, refId: approval.id, ...approvalText(approval, names), createdAt: approval.createdAt };
}

// Tells the alerts stream which approvals still wait for the owner, so a device that was away catches up with those
// and not with ones already settled.
export class ApprovalAlerts {
  readonly #store: ApprovalStore;
  readonly #wanted: () => boolean;
  readonly #namesOf: (approval: Approval) => ApprovalNames;
  readonly #now: () => number;

  constructor(store: ApprovalStore, wanted: () => boolean, namesOf: (approval: Approval) => ApprovalNames, now: () => number = Date.now) {
    this.#store = store;
    this.#wanted = wanted;
    this.#namesOf = namesOf;
    this.#now = now;
  }

  waitingIds(): string[] {
    return this.#store.pendingIds();
  }

  // An alert for each approval that still waits, oldest first. An approval past its wait is about to expire, so it
  // raises none. Neither does one that raised no alert when it came, nor any while the owner has approval alerts off.
  waiting(): Alert[] {
    if (!this.#wanted()) return [];
    const approvals = this.waitingIds().map((id) => this.#store.get(id));
    const due = approvals.filter((approval) => this.#store.alerted(approval.id) && approval.expiresAt > this.#now());
    return due.sort((a, b) => a.createdAt - b.createdAt).map((approval) => approvalAlert(approval, this.#namesOf(approval)));
  }

  // Whether a missed alert should still reach a device: an approval's only while it waits, and any other kind always.
  isDue(alert: Alert): boolean {
    return alert.kind !== "approval" || this.#store.find(alert.refId)?.status === "pending";
  }
}
