import { ALERT_CHOICES, type AppController } from "@botsman/client-core";
import { useAlertSettings } from "@botsman/client-core/react";
import { ErrorText, Page, ToggleRow } from "../components/page.tsx";
import { Button } from "../components/ui/button.tsx";
import { BackgroundSection } from "../components/background-section.tsx";
import type { Autostart, NotificationPermission } from "../platform.ts";

// Whether this page may show notifications, and a way to ask. `ask` is missing where the page never notifies itself.
export type NotificationChoice = { permission: NotificationPermission; ask: (() => Promise<void>) | undefined };

// Everything about alerts: which kinds reach every device, the browser's permission, and the connection that keeps
// alerts coming while the window is closed.
export function AlertsScreen({ app, notifications, autostart }: { app: AppController; notifications: NotificationChoice; autostart: Autostart | undefined }) {
  const { alertSettings, save } = useAlertSettings();
  return (
    <Page title="Alerts" back="#/settings">
      <p className="text-sm text-muted-foreground">These apply to every device signed in to this server.</p>
      {alertSettings === undefined ? <p className="text-sm text-muted-foreground">This server doesn't keep alert settings yet.</p> : null}
      {alertSettings === undefined
        ? null
        : ALERT_CHOICES.map((choice) => <ToggleRow key={choice.kind} title={choice.label} detail={choice.detail} on={alertSettings[choice.kind]} onChange={(on) => void save.run(choice.kind, on)} />)}
      <ErrorText>{save.error}</ErrorText>
      <BrowserNotifications choice={notifications} />
      {app.background === undefined ? null : <BackgroundSection background={app.background} autostart={autostart} />}
    </Page>
  );
}

const PERMISSION_TEXT: Record<NotificationPermission, string> = {
  granted: "On. Alerts show while this page is open in the background.",
  denied: "Blocked in this browser's site settings.",
  default: "Off. Alerts show only inside the page.",
  unsupported: "This browser can't show notifications.",
};

function BrowserNotifications({ choice }: { choice: NotificationChoice }) {
  if (choice.ask === undefined) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
      <span>
        <span className="block text-sm font-semibold">Browser notifications</span>
        <span className="block text-xs text-muted-foreground">{PERMISSION_TEXT[choice.permission]}</span>
      </span>
      {choice.permission === "default" ? <Button onClick={() => void choice.ask?.()}>Turn on</Button> : null}
    </div>
  );
}
