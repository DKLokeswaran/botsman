import { THEME_MODES, type ThemeMode, type AppController, deviceDetail, type DeviceSession } from "@botsman/client-core";
import { useDevices, useServerAccount } from "@botsman/client-core/react";
import { ErrorText, LinkRow, Page, Segmented } from "../components/page.tsx";
import { Button } from "../components/ui/button.tsx";
import { AppVersion } from "../components/app-version.tsx";
import { ServerVersion } from "../components/server-version.tsx";

// This device's theme choice and the way to change it.
export type ThemeChoice = [ThemeMode, (mode: ThemeMode) => void];

// Alerts, providers, signed-in devices, the theme, the server's and the app's versions, and the server this app uses.
export function SettingsScreen({ app, theme }: { app: AppController; theme: ThemeChoice }) {
  const account = useServerAccount(app);
  return (
    <Page title="Settings" subtitle={account.host} back="#/">
      <LinkRow href="#/alerts" title="Alerts" detail="Which alerts reach you, and how this device shows them" />
      <LinkRow href="#/providers" title="Model providers" detail="Keys and sign-ins for the models your bots use" />
      <Devices />
      <h2 className="font-display text-sm font-bold uppercase">Mode</h2>
      <Segmented label="Mode" options={THEME_MODES} value={theme[0]} onChange={theme[1]} />
      <h2 className="font-display text-sm font-bold uppercase">Server</h2>
      <ServerVersion app={app} />
      <h2 className="font-display text-sm font-bold uppercase">This app</h2>
      <AppVersion updates={app.updates} />
      <ErrorText>{account.error}</ErrorText>
      <div className="flex gap-2">
        <Button disabled={account.busy} onClick={account.signOut}>
          Sign out
        </Button>
        {account.changeServer === undefined ? null : (
          <Button disabled={account.busy} onClick={account.changeServer}>
            Change server
          </Button>
        )}
      </div>
    </Page>
  );
}

function Devices() {
  const { devices, error, revoke } = useDevices();
  return (
    <>
      <h2 className="font-display text-sm font-bold uppercase">Signed-in devices</h2>
      <ErrorText>{error}</ErrorText>
      {devices === undefined ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {(devices ?? []).map((session) => (
        <DeviceRow key={session.id} session={session} busy={revoke.busy} onRevoke={() => void revoke.run(session.id)} />
      ))}
    </>
  );
}

function DeviceRow({ session, busy, onRevoke }: { session: DeviceSession; busy: boolean; onRevoke: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5">
      <span>
        <span className="block text-sm font-semibold">{session.deviceName}</span>
        <span className="block text-xs text-muted-foreground">{deviceDetail(session)}</span>
      </span>
      {session.current ? null : (
        <Button variant="danger" disabled={busy} onClick={onRevoke}>
          Sign out
        </Button>
      )}
    </div>
  );
}
