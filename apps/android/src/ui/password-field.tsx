import { usePasswordReveal } from "@botsman/client-core/react";
import { ICONS } from "@botsman/tokens";
import { Pressable, StyleSheet } from "react-native";
import { useTheme } from "../theme";
import { MarkIcon } from "./avatar";
import { Field, type FieldProps } from "./field";

// The owner password's box, with an eye button that shows what is typed.
export function PasswordField(props: Omit<FieldProps, "secureTextEntry">) {
  const { colors } = useTheme();
  const { shown, label, toggle } = usePasswordReveal();
  const eye = (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={toggle} style={styles.eye}>
      <MarkIcon paths={shown ? ICONS.hide : ICONS.show} size={20} color={colors.mutedForeground} />
    </Pressable>
  );
  return <Field {...props} secureTextEntry={!shown} button={eye} />;
}

const styles = StyleSheet.create({
  eye: { position: "absolute", top: 0, bottom: 0, right: 0, width: 48, alignItems: "center", justifyContent: "center" },
});
