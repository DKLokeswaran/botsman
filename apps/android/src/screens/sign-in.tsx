import type { AppController, BotsmanClient } from "@botsman/client-core";
import { useSignInForm } from "@botsman/client-core/react";
import { StyleSheet, View } from "react-native";
import { space } from "../theme";
import { Button } from "../ui/button";
import { EntryCard } from "../ui/entry-card";
import { PasswordField } from "../ui/password-field";

// Asks for the owner's password, on a new device or after a session ends.
export function SignInScreen({ app, client }: { app: AppController; client: BotsmanClient }) {
  const form = useSignInForm(client);
  return (
    <EntryCard title="Sign in" lede={`Enter the owner password for ${client.baseUrl}.`} error={form.error}>
      <PasswordField
        label="Owner password"
        value={form.password}
        onChangeText={form.setPassword}
        onSubmitEditing={form.submit}
        hint="Forgot your password? Reset it on the server. The steps are in the server guide, docs/operations/server.md."
      />
      <View style={styles.row}>
        <Button label="Sign in" variant="primary" grow disabled={!form.ready} onPress={form.submit} />
        {app.canChangeServer ? <Button label="Change server" onPress={() => void app.changeServer()} /> : null}
      </View>
    </EntryCard>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", gap: space[2] } });
