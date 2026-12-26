import { useProviderList } from "@botsman/client-core/react";
import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme";
import { Button } from "./button";
import { ErrorText, Note, pageStyles } from "./page";

// Every provider, with a button that opens its settings. Used by the providers screen and first-run setup.
export function ProviderList({ onOpen }: { onOpen: (providerId: string) => void }) {
  const { colors } = useTheme();
  const { rows, error } = useProviderList();
  return (
    <>
      <ErrorText>{error}</ErrorText>
      {rows === undefined && error === undefined ? <Note>Loading…</Note> : null}
      {rows?.map((row) => (
        <View key={row.id} style={[pageStyles.row, { borderColor: colors.border }]}>
          <View style={styles.grow}>
            <Text style={[pageStyles.rowTitle, { color: colors.foreground }]}>{row.name}</Text>
            <Text style={[pageStyles.small, { color: row.connected ? colors.primary : colors.mutedForeground }]}>{row.status}</Text>
          </View>
          <Button label={row.openLabel} variant={row.connected ? "ghost" : "primary"} onPress={() => onOpen(row.id)} />
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
});
