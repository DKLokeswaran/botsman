import type { AppController } from "@botsman/client-core";
import { useAppName, useProviderStep } from "@botsman/client-core/react";
import { useEffect, useState } from "react";
import { BackHandler, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { fontFamilies, space, useTheme } from "../theme";
import { Button } from "../ui/button";
import { ErrorText, Note } from "../ui/page";
import { ProviderList } from "../ui/provider-list";
import { ProviderSettings } from "../ui/provider-settings";

// First run, after setup: connect the model provider bots need to run and select its models. It can be skipped and
// done later in Settings.
export function AddProviderScreen({ app }: { app: AppController }) {
  const appName = useAppName();
  const { colors } = useTheme();
  const step = useProviderStep(app);
  const [openId, setOpenId] = useState<string>();
  const back = () => setOpenId(undefined);
  useBackButton(openId !== undefined, back);
  if (openId !== undefined) return <ProviderSettings providerId={openId} onBack={back} />;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={[styles.wordmark, { color: colors.foreground }]}>{appName.toUpperCase()}</Text>
        <Note>Step 2 of 2</Note>
        <Text style={[styles.title, { color: colors.foreground }]}>ADD A MODEL PROVIDER</Text>
        <Note>Bots need one provider to run. Connect it, then select the models you want to use. Its key or sign-in is stored only on the server, and it can't be viewed after saving.</Note>
        <ProviderList onOpen={setOpenId} />
        <ErrorText>{step.error}</ErrorText>
        <View style={styles.buttons}>
          <Button label="Skip for now" variant="text" disabled={!step.canSkip} onPress={step.finish} />
          <Button label="Continue" variant="primary" disabled={!step.canContinue} onPress={step.finish} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// The phone's back button returns to the list. This step is outside the app's navigation, so back would close the app.
function useBackButton(active: boolean, onBack: () => void) {
  useEffect(() => {
    if (!active) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => (onBack(), true));
    return () => subscription.remove();
  }, [active, onBack]);
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { padding: space[4], gap: space[4] },
  wordmark: { fontFamily: fontFamilies.displayRegular, fontSize: 18, letterSpacing: 6 },
  title: { fontFamily: fontFamilies.display, fontSize: 20 },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: space[2] },
});
