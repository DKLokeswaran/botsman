import type { Alert } from "@botsman/protocol";

// The notifications an open app has posted for approvals, each with how to close it. The server sends a waiting
// approval again after it restarts, so an approval notifies once, and its notification closes when it is settled.
export class AlertNotifications {
  readonly #approvals = new Map<string, () => void>();

  // Posts an alert's notification with `show`, which returns how to close it.
  post(alert: Alert, show: () => () => void): void {
    if (alert.kind !== "approval") return void show();
    if (!this.#approvals.has(alert.refId)) this.#approvals.set(alert.refId, show());
  }

  // Closes the notification of every approval that no longer waits for the owner.
  closeSettled(waitingIds: readonly string[]): void {
    for (const approvalId of [...this.#approvals.keys()]) if (!waitingIds.includes(approvalId)) this.#close(approvalId);
  }

  // Closes every approval's notification, for when the app can no longer hear that one was settled.
  closeAll(): void {
    this.closeSettled([]);
  }

  #close(approvalId: string): void {
    this.#approvals.get(approvalId)?.();
    this.#approvals.delete(approvalId);
  }
}
