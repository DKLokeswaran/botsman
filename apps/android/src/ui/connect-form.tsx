import type { Provider } from "@botsman/client-core";
import { useApiKeyForm, useConnectForm, useLoginPrompt, useLoginSteps, useProviderSignIn } from "@botsman/client-core/react";
import * as Linking from "expo-linking";
import { StyleSheet, Text, View } from "react-native";
import { fontFamilies, space, useTheme } from "../theme";
import { Button } from "./button";
import { Field } from "./field";
import { ErrorText, Note, pageStyles, Segmented } from "./page";

// Connects a provider with an API key or a sign-in. `onDone` runs once a key is saved.
export function ConnectForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const { method, setMethod, methods } = useConnectForm(provider);
  return (
    <View style={styles.group}>
      {methods === undefined ? null : <Segmented label="How to connect" options={methods} value={method} onChange={setMethod} />}
      {method === "api_key" ? <ApiKeyForm provider={provider} onDone={onDone} /> : <SignIn provider={provider} />}
    </View>
  );
}

function ApiKeyForm({ provider, onDone }: { provider: Provider; onDone: () => void }) {
  const form = useApiKeyForm(provider, onDone);
  return (
    <View style={styles.group}>
      <Field label={form.label} secureTextEntry value={form.key} onChangeText={form.setKey} />
      <ErrorText>{form.error}</ErrorText>
      <Button label="Save key" variant="primary" disabled={!form.ready} onPress={form.submit} />
    </View>
  );
}

// A browser sign-in the server runs: open the address, enter any code there, and answer what the provider asks.
function SignIn({ provider }: { provider: Provider }) {
  const { login, start, restart } = useProviderSignIn(provider);
  if (login === undefined)
    return (
      <View style={styles.group}>
        <ErrorText>{start.error}</ErrorText>
        <Button label="Start sign-in" variant="primary" disabled={start.busy} onPress={() => void start.run()} />
      </View>
    );
  return <LoginSteps login={login} onRestart={restart} />;
}

type Login = NonNullable<ReturnType<typeof useProviderSignIn>["login"]>;
type SignInSteps = ReturnType<typeof useLoginSteps>;

// The running sign-in: the address to open, any code to enter, the provider's question, and how it ended.
function LoginSteps({ login, onRestart }: { login: Login; onRestart: () => void }) {
  const { colors } = useTheme();
  const { link, linkText, code, prompt, line, cancel } = useLoginSteps(login);
  return (
    <View style={styles.group}>
      {link === undefined ? null : (
        <View style={styles.group}>
          <Note>{linkText}</Note>
          <Button label="Open in browser" variant="primary" onPress={() => void Linking.openURL(link.url)} />
          <Text selectable style={[pageStyles.small, { color: colors.mutedForeground }]}>
            {link.url}
          </Text>
        </View>
      )}
      {code === undefined ? null : (
        <View style={styles.group}>
          <Note>Enter this code on the provider's page:</Note>
          <Text selectable style={[styles.code, { color: colors.foreground }]}>
            {code.userCode}
          </Text>
          <Button label="Open the page" variant="ghost" onPress={() => void Linking.openURL(code.verificationUri)} />
        </View>
      )}
      {prompt === undefined ? null : <LoginPrompt key={prompt.promptId} loginId={login.id} prompt={prompt} />}
      <LoginOutcome line={line} cancel={cancel} onRestart={onRestart} />
    </View>
  );
}

// Progress while the sign-in runs, how it ended, and a way to cancel it or start again.
function LoginOutcome({ line, cancel, onRestart }: Pick<SignInSteps, "line" | "cancel"> & { onRestart: () => void }) {
  const { colors } = useTheme();
  return (
    <>
      {line?.tone === "muted" ? <Note>{line.text}</Note> : null}
      {line?.tone === "good" ? <Text style={[pageStyles.rowTitle, { color: colors.primary }]}>{line.text}</Text> : null}
      {line?.tone === "bad" ? <ErrorText>{line.text}</ErrorText> : null}
      {cancel === undefined ? <Button label="Start again" variant="text" onPress={onRestart} /> : <Button label="Cancel sign-in" variant="text" onPress={cancel} />}
    </>
  );
}

function LoginPrompt({ loginId, prompt }: { loginId: string; prompt: NonNullable<SignInSteps["prompt"]> }) {
  const { value, setValue, answer } = useLoginPrompt(loginId, prompt);
  return (
    <View style={styles.group}>
      {prompt.kind === "select" ? (
        <>
          <Note>{prompt.message}</Note>
          <Segmented label={prompt.message} options={prompt.options.map((option) => ({ value: option.id, label: option.label }))} value={value} onChange={setValue} />
        </>
      ) : (
        <Field label={prompt.message} secureTextEntry={prompt.kind === "secret"} placeholder={prompt.placeholder ?? undefined} value={value} onChangeText={setValue} />
      )}
      <ErrorText>{answer.error}</ErrorText>
      <Button label="Continue" variant="primary" disabled={answer.busy} onPress={() => void answer.run()} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  code: { fontFamily: fontFamilies.mono, fontSize: 22, letterSpacing: 2 },
});
