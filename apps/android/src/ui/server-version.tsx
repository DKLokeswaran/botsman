import { type AppController, serverUpdate, serverUpdateSteps, serverVersionLine, type Health } from "@botsman/client-core";
import { useCopied, useStore } from "@botsman/client-core/react";
import * as Clipboard from "expo-clipboard";
import { StyleSheet, Text, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../theme";
import { Button } from "./button";
import { pageStyles } from "./page";

// The connected server's version, or, when a newer release exists, both versions and how to update.
export function ServerVersion({ app }: { app: AppController }) {
  const { colors } = useTheme();
  const health = useStore(app.serverHealth);
  if (health === undefined) return null;
  if (serverUpdate(health) !== undefined) return <ServerUpdateSteps health={health} />;
  return (
    <View style={[pageStyles.row, { borderColor: colors.border }]}>
      <Text style={[pageStyles.small, { color: colors.foreground }]}>{serverVersionLine(health)}</Text>
    </View>
  );
}

// The command that updates the server, with a button to copy it. The owner runs it on the server itself.
export function ServerUpdateSteps({ health }: { health: Health | undefined }) {
  const { colors } = useTheme();
  const steps = serverUpdateSteps(health);
  const { label, copy } = useCopied(Clipboard.setStringAsync);
  return (
    <View accessibilityRole="alert" style={[styles.notice, { borderColor: colors.primary }]}>
      {steps.release === undefined ? null : (
        <View>
          <Text style={[styles.text, styles.title, { color: colors.foreground }]}>{steps.release.title}</Text>
          <View style={styles.versions}>
            <Text style={[styles.text, { color: colors.mutedForeground }]}>{steps.release.installed}</Text>
            <Text style={[styles.text, { color: colors.foreground }]}>{steps.release.latest}</Text>
          </View>
        </View>
      )}
      <Text style={[styles.text, { color: colors.foreground }]}>{steps.text}</Text>
      <Text selectable style={[styles.command, { color: colors.foreground, backgroundColor: colors.muted }]}>
        {steps.command}
      </Text>
      <View style={styles.copy}>
        <Button label={label} onPress={() => void copy(steps.command)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { borderWidth: 1, borderRadius: radius.md, padding: space[3], gap: space[2] },
  text: { fontFamily: fontFamilies.body, fontSize: 14, lineHeight: 21 },
  title: { fontFamily: fontFamilies.bodySemiBold },
  versions: { flexDirection: "row", flexWrap: "wrap", columnGap: space[4] },
  copy: { alignItems: "flex-end" },
  command: { fontFamily: fontFamilies.mono, fontSize: 14, borderRadius: radius.md, paddingHorizontal: space[2], paddingVertical: space[1] },
});
