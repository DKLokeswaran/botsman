import { THEME_MODES, deviceDetail, type DeviceSession } from "@botsman/client-core";
import { useDevices, useServerAccount } from "@botsman/client-core/react";
import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { useAppController } from "../src/app-context";
import { space, useTheme, useThemeMode } from "../src/theme";
import { Button } from "../src/ui/button";
import { ErrorText, LinkRow, Note, Page, pageStyles, SectionTitle, Segmented } from "../src/ui/page";
import { AppVersion } from "../src/ui/app-version";
import { ServerVersion } from "../src/ui/server-version";

// Alerts, providers, signed-in devices, the theme, the server's and the app's versions, and the server this app uses.
export default function SettingsScreen() {
  const app = useAppController();
  const account = useServerAccount(app);
  const themeMode = useThemeMode();
  return (
    <Page title="Settings" subtitle={account.host}>
      <LinkRow title="Alerts" detail="Which alerts reach you, and how this device shows them" onPress={() => router.push("/alerts")} />
      <LinkRow title="Model providers" detail="Keys and sign-ins for the models your bots use" onPress={() => router.push("/providers")} />
      <Devices />
      <SectionTitle>Mode</SectionTitle>
      <Segmented label="Mode" options={THEME_MODES} value={themeMode[0]} onChange={themeMode[1]} />
      <SectionTitle>Server</SectionTitle>
      <ServerVersion app={app} />
      <SectionTitle>This app</SectionTitle>
      <AppVersion updates={app.updates} />
      <ErrorText>{account.error}</ErrorText>
      <View style={styles.row}>
        <Button label="Sign out" disabled={account.busy} onPress={account.signOut} />
        {account.changeServer === undefined ? null : <Button label="Change server" disabled={account.busy} onPress={account.changeServer} />}
      </View>
    </Page>
  );
}

function Devices() {
  const { devices, error, revoke } = useDevices();
  return (
    <>
      <SectionTitle>Signed-in devices</SectionTitle>
      <ErrorText>{error}</ErrorText>
      {devices === undefined ? <Note>Loading…</Note> : null}
      {(devices ?? []).map((session) => (
        <DeviceRow key={session.id} session={session} busy={revoke.busy} onRevoke={() => void revoke.run(session.id)} />
      ))}
    </>
  );
}

function DeviceRow({ session, busy, onRevoke }: { session: DeviceSession; busy: boolean; onRevoke: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={[pageStyles.row, { borderColor: colors.border }]}>
      <View style={styles.grow}>
        <Text style={[pageStyles.rowTitle, { color: colors.foreground }]}>{session.deviceName}</Text>
        <Text style={[pageStyles.small, { color: colors.mutedForeground }]}>{deviceDetail(session)}</Text>
      </View>
      {session.current ? null : <Button label="Sign out" variant="danger" disabled={busy} onPress={onRevoke} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space[2] },
  grow: { flex: 1 },
});
