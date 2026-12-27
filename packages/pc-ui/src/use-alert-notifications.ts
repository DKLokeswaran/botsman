import { type Alert, AlertNotifications, type BotsmanClient } from "@botsman/client-core";
import { useEffect, useRef } from "react";
import type { PageNotifications } from "./platform.ts";
import { chatHref } from "./use-route.ts";

// Shows a notification for each alert, with the alert's own text and the app's icon, while the page is open but not in
// front, and closes an approval's once it is settled or the page goes away. A click brings up that bot's chat.
export function useAlertNotifications(client: BotsmanClient, notifications: PageNotifications | undefined, allowed: boolean, icon: string | undefined): void {
  // The icon is drawn after the page opens, so it is read when each notification shows rather than restarting the stream.
  const iconRef = useRef(icon);
  iconRef.current = icon;
  useEffect(() => {
    if (notifications === undefined || !allowed) return;
    const posted = new AlertNotifications();
    const closeAll = () => posted.closeAll();
    const show = (alert: Alert) =>
      notifications.show(alert.title, alert.body, iconRef.current, () => {
        window.focus();
        window.location.hash = chatHref(alert.botId);
      });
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
  }, [client, notifications, allowed]);
}
