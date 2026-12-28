import { ALERT_CHOICES } from "@botsman/client-core";
import { useAlertSettings } from "@botsman/client-core/react";
import { useAppController } from "../src/app-context";
import { BackgroundSection } from "../src/ui/background-section";
import { ErrorText, Note, Page, ToggleRow } from "../src/ui/page";

// Everything about alerts: which kinds reach every device, and the connection that keeps alerts coming while the app is
// closed, with the phone settings it needs.
export default function AlertsScreen() {
  const app = useAppController();
  const { alertSettings, save } = useAlertSettings();
  return (
    <Page title="Alerts">
      <Note>These apply to every device signed in to this server.</Note>
      {alertSettings === undefined ? <Note>This server doesn't keep alert settings yet.</Note> : null}
      {alertSettings === undefined
        ? null
        : ALERT_CHOICES.map((choice) => <ToggleRow key={choice.kind} title={choice.label} detail={choice.detail} on={alertSettings[choice.kind]} onChange={(on) => void save.run(choice.kind, on)} />)}
      <ErrorText>{save.error}</ErrorText>
      {app.background === undefined ? null : <BackgroundSection background={app.background} />}
    </Page>
  );
}
