import { useAppName } from "@botsman/client-core/react";
import { type Alert, AlertNotifications, alertText, type BotsmanClient } from "@botsman/client-core";
import { useEffect } from "react";
import type { PageNotifications } from "./platform.ts";
import { chatHref } from "./use-route.ts";

// Shows a notification for each alert while the page is open but not in front, and closes an approval's once it is
// settled or the page goes away. Each is tagged with the alert's id, so another tab or a reload showing the same alert
// replaces it rather than adding a second. A click brings up that bot's chat.
export function useAlertNotifications(client: BotsmanClient, notifications: PageNotifications | undefined, allowed: boolean): void {
  const appName = useAppName();
  useEffect(() => {
    if (notifications === undefined || !allowed) return;
    const posted = new AlertNotifications();
    const closeAll = () => posted.closeAll();
    const show = (alert: Alert) => {
      const text = alertText(appName, alert, client.server.get().bots);
      return notifications.show(text.title, text.body, alert.id, () => {
        window.focus();
        window.location.hash = chatHref(alert.botId);
      });
    };
    const unfollow = client.followAlerts({
      onAlert: (alert) => !document.hasFocus() && posted.post(alert, () => show(alert)),
      onWaiting: (approvalIds) => posted.closeSettled(approvalIds),
    });
    window.addEventListener("pagehide", closeAll);
    return () => {
      unfollow();
      window.removeEventListener("pagehide", closeAll);
      closeAll();
    };
  }, [appName, client, notifications, allowed]);
}
