import { useRoutine, useRoutineRuns } from "@botsman/client-core/react";
import { router, useLocalSearchParams } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../../src/theme";
import { Button } from "../../src/ui/button";
import { ErrorText, Note, Page } from "../../src/ui/page";

// A routine's last runs, newest first. A posted result opens at its message in the chat.
export default function RoutineRunsScreen() {
  const { routineId } = useLocalSearchParams<{ routineId: string }>();
  const { colors } = useTheme();
  const routine = useRoutine(routineId);
  const { rows, subtitle, loading, emptyText, error } = useRoutineRuns(routine);
  if (routine === undefined)
    return (
      <Page title="History">
        <Note>That routine is gone.</Note>
      </Page>
    );
  const open = (message: string) => router.push({ pathname: "/chat/[botId]", params: { botId: routine.botId, message } });
  return (
    <Page title={routine.name} subtitle={subtitle}>
      <Note>The last 100 runs. Open shows a posted result in the bot's chat.</Note>
      <ErrorText>{error}</ErrorText>
      {loading ? <Note>Loading…</Note> : null}
      {emptyText === undefined ? null : <Note>{emptyText}</Note>}
      {rows.map((row) => (
        <View key={row.id} style={[styles.row, { borderColor: colors.border }]}>
          <View style={styles.text}>
            <Text style={[styles.title, { color: row.failed ? colors.destructive : colors.foreground }]}>{row.title}</Text>
            <Text style={[styles.small, { color: colors.mutedForeground }]}>{row.when}</Text>
            {row.detail === undefined ? null : <Text style={[styles.small, { color: colors.mutedForeground }]}>{row.detail}</Text>}
            {row.stats === undefined ? null : <Text style={[styles.small, { color: colors.mutedForeground }]}>{row.stats}</Text>}
          </View>
          {row.messageId === undefined ? null : <Button label="Open in chat" variant="text" onPress={() => open(row.messageId!)} />}
        </View>
      ))}
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space[3], borderWidth: 1, borderRadius: radius.md, padding: space[3] },
  text: { flex: 1, minWidth: 0 },
  title: { fontFamily: fontFamilies.bodySemiBold, fontSize: 14 },
  small: { fontFamily: fontFamilies.body, fontSize: 12 },
});
