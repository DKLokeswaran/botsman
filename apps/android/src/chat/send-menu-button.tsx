import type { useComposer } from "@botsman/client-core/react";
import { MENU_ARROW } from "@botsman/tokens";
import { useEffect, useState } from "react";
import { BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../theme";
import { MarkIcon } from "../ui/avatar";

type Composing = ReturnType<typeof useComposer>;

// Sends in the current mode. The arrow beside it opens a menu that switches the mode without sending.
export function SendMenuButton({ composing }: { composing: Composing }) {
  const { colors } = useTheme();
  const { empty, send, sendLabel } = composing;
  const [open, setOpen] = useState(false);
  const sendAndClose = () => {
    setOpen(false);
    send();
  };
  const half = { backgroundColor: colors.primary };
  return (
    <View style={styles.box}>
      {open ? <SendMenu composing={composing} onClose={() => setOpen(false)} /> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: empty }} disabled={empty} onPress={sendAndClose} style={[styles.half, styles.send, half, { opacity: empty ? 0.5 : 1 }]}>
        <Text style={[styles.label, { color: colors.primaryForeground }]}>{sendLabel}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Change how to send" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[styles.half, styles.arrow, half]}>
        <MarkIcon paths={MENU_ARROW.paths} size={MENU_ARROW.size} color={colors.primaryForeground} stroke={MENU_ARROW.stroke} />
      </Pressable>
    </View>
  );
}

// The ways of sending, above the button. A tap outside or the back button closes it.
function SendMenu({ composing, onClose }: { composing: Composing; onClose: () => void }) {
  const { colors } = useTheme();
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => (onClose(), true));
    return () => subscription.remove();
  }, [onClose]);
  return (
    <>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.outside} />
      <View accessibilityRole="menu" accessibilityLabel="How to send" style={[styles.menu, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {composing.choices.map((choice) => (
          <Pressable
            key={choice.mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: choice.chosen }}
            onPress={() => (composing.pickMode(choice.mode), onClose())}
            android_ripple={{ color: colors.accent }}
            style={[styles.option, choice.chosen && { backgroundColor: colors.accent }]}
          >
            <Text style={[styles.label, { color: choice.chosen ? colors.primary : colors.foreground }]}>{choice.label}</Text>
            <Text style={[styles.note, { color: colors.mutedForeground }]}>{choice.note}</Text>
          </Pressable>
        ))}
      </View>
    </>
  );
}

// Far enough past every edge of the button to cover the screen.
const PAST_SCREEN = -3000;

const styles = StyleSheet.create({
  box: { flexDirection: "row", gap: 1 },
  half: { minHeight: 40, alignItems: "center", justifyContent: "center" },
  send: { paddingHorizontal: space[4], borderTopLeftRadius: radius.md, borderBottomLeftRadius: radius.md },
  arrow: { width: 40, borderTopRightRadius: radius.md, borderBottomRightRadius: radius.md },
  outside: { position: "absolute", top: PAST_SCREEN, bottom: PAST_SCREEN, left: PAST_SCREEN, right: PAST_SCREEN },
  menu: { position: "absolute", right: 0, bottom: "100%", marginBottom: space[2], width: 224, borderWidth: 1, borderRadius: radius.lg, padding: space[1] },
  option: { borderRadius: radius.md, paddingHorizontal: space[3], paddingVertical: space[2] },
  label: { fontFamily: fontFamilies.bodySemiBold, fontSize: 14 },
  note: { fontFamily: fontFamilies.body, fontSize: 12 },
});
