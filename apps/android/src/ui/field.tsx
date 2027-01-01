import type { ReactNode } from "react";
import { StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../theme";

export type FieldProps = TextInputProps & { label: string; hint?: string };

// A labelled text input. `button` sits inside the box, at its end.
export function Field({ label, hint, button, ...rest }: FieldProps & { button?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.mutedForeground}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.input, button === undefined ? null : styles.besideButton, { color: colors.foreground, borderColor: colors.input, backgroundColor: colors.background }]}
          {...rest}
        />
        {button}
      </View>
      {hint === undefined ? null : <Text style={[styles.hint, { color: colors.mutedForeground }]}>{hint}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: space[2] },
  label: { fontFamily: fontFamilies.bodyMedium, fontSize: 14 },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2], fontFamily: fontFamilies.body, fontSize: 14, minHeight: 44 },
  besideButton: { paddingRight: 48 },
  hint: { fontFamily: fontFamilies.body, fontSize: 12 },
});
