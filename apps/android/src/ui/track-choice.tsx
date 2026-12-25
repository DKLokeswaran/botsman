import { TRACK_CHOICES, type UpdateChecker } from "@botsman/client-core";
import { useReleaseTrack } from "@botsman/client-core/react";
import { StyleSheet, Text, View } from "react-native";
import { space, useTheme } from "../theme";
import { pageStyles, Segmented } from "./page";

// Which releases this app gets: stable only, or nightly builds too. An app with no tracks shows nothing.
export function TrackChoice({ updates }: { updates: UpdateChecker | undefined }) {
  const { colors } = useTheme();
  const choice = useReleaseTrack(updates);
  if (choice === undefined) return null;
  return (
    <View style={styles.group}>
      <Segmented label="Release track" options={TRACK_CHOICES} value={choice.track} onChange={choice.choose} disabled={choice.disabled} />
      <Text style={[pageStyles.small, { color: colors.mutedForeground }]}>{choice.hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
});
