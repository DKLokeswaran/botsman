import { LegendList } from "@legendapp/list/react-native";
import type { ModelInfo, Provider } from "@botsman/client-core";
import { useModelSelection, useProviderSettings } from "@botsman/client-core/react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../theme";
import { Button } from "./button";
import { ConnectForm } from "./connect-form";
import { Field } from "./field";
import { ErrorText, Note, PageFrame, pageStyles, SectionTitle, ToggleRow } from "./page";

type Settings = ReturnType<typeof useProviderSettings>;

// Everything about one provider: its connect form, and once it is connected, its connection and its models. First-run
// setup shows it outside the app's navigation, so it passes its own way back.
export function ProviderSettings({ providerId, onBack }: { providerId: string; onBack: () => void }) {
  const settings = useProviderSettings(providerId, onBack);
  const { provider, problem } = settings;
  return (
    <PageFrame title={settings.title} onBack={onBack}>
      {provider?.connected ? (
        <ConnectedProvider provider={provider} settings={settings} />
      ) : (
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <ErrorText>{problem}</ErrorText>
          {provider === undefined && problem === undefined ? <Note>Loading…</Note> : null}
          {provider === undefined ? null : <ConnectForm provider={provider} onDone={() => undefined} />}
        </ScrollView>
      )}
    </PageFrame>
  );
}

// How far above and below the screen rows are drawn, about one screen, so a fast scroll doesn't run into blank space.
const DRAW_DISTANCE = 1000;

// A provider can have hundreds of models, so they are drawn as a virtual list with everything else above them.
function ConnectedProvider({ provider, settings }: { provider: Provider; settings: Settings }) {
  const selection = useModelSelection(provider);
  return (
    <LegendList
      data={selection.models}
      keyExtractor={(model) => model.id}
      renderItem={({ item }) => <ModelRow model={item} onToggle={selection.toggle} />}
      estimatedItemSize={48}
      drawDistance={DRAW_DISTANCE}
      recycleItems
      keyboardShouldPersistTaps="handled"
      style={styles.list}
      contentContainerStyle={styles.listContent}
      ListHeaderComponent={
        <View style={styles.header}>
          <Connection provider={provider} settings={settings} />
          <ModelTools selection={selection} />
        </View>
      }
      ListEmptyComponent={<Note>{selection.emptyText}</Note>}
    />
  );
}

// How the provider is connected, with a way to replace its key or sign-in and to remove it.
function Connection({ provider, settings }: { provider: Provider; settings: Settings }) {
  const { colors } = useTheme();
  const { status, replacing, replaceLabel, toggleReplacing, remove } = settings;
  return (
    <>
      <SectionTitle>Connection</SectionTitle>
      <Text style={[styles.text, { color: colors.primary }]}>{status}</Text>
      <View style={styles.buttons}>
        <Button label={replaceLabel} onPress={toggleReplacing} />
        <Button label="Remove" variant="danger" disabled={remove.busy} onPress={() => void remove.run()} />
      </View>
      <ErrorText>{remove.error}</ErrorText>
      {replacing ? <ConnectForm provider={provider} onDone={toggleReplacing} /> : null}
    </>
  );
}

// Above the models: whether new ones are selected, the search, how many are selected, and selecting or clearing the ones shown.
function ModelTools({ selection }: { selection: ReturnType<typeof useModelSelection> }) {
  return (
    <>
      <SectionTitle>Models</SectionTitle>
      <Note>Model pickers show only the models you select.</Note>
      <ToggleRow title="Select new models automatically" detail="Applies to models this provider adds from now on" on={selection.selectNew} onChange={selection.setSelectNew} />
      <Field label="Search" placeholder="Search by name" value={selection.query} onChangeText={selection.setQuery} />
      <Note>{selection.count}</Note>
      <View style={styles.buttons}>
        <Button label="Select all" onPress={selection.selectShown} />
        <Button label="Clear" onPress={selection.clearShown} />
      </View>
      <ErrorText>{selection.error}</ErrorText>
    </>
  );
}

function ModelRow({ model, onToggle }: { model: ModelInfo; onToggle: (model: ModelInfo) => void }) {
  const { colors } = useTheme();
  const { selected, name } = model;
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={name} accessibilityState={{ checked: selected }} onPress={() => onToggle(model)} android_ripple={{ color: colors.accent }} style={styles.model}>
      <View style={[styles.box, { borderColor: selected ? colors.primary : colors.input }, selected && { backgroundColor: colors.primary }]}>{selected ? <Text style={[styles.tick, { color: colors.primaryForeground }]}>✓</Text> : null}</View>
      <Text style={[pageStyles.rowTitle, styles.name, { color: colors.foreground }]}>{name}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  body: { padding: space[4], gap: space[4] },
  list: { flex: 1 },
  listContent: { padding: space[4] },
  header: { gap: space[3], paddingBottom: space[2] },
  text: { fontFamily: fontFamilies.body, fontSize: 14 },
  buttons: { flexDirection: "row", gap: space[2] },
  model: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 48, paddingVertical: space[2] },
  box: { width: 20, height: 20, borderWidth: 1, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  tick: { fontSize: 13, lineHeight: 16 },
  name: { flex: 1 },
});
