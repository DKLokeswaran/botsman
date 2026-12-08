import type { Routine, RoutineCard, RoutineGroup } from "@botsman/client-core";
import { useRoutineActions, useRoutineCard, useRoutines } from "@botsman/client-core/react";
import { router } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../theme";
import { Button } from "../ui/button";
import { ErrorText, Note, Page, SectionTitle } from "../ui/page";

// Every bot's routines under its name, or one bot's routines when `botId` is given.
export function RoutineListScreen({ botId }: { botId?: string | undefined }) {
  const { groups, empty, emptyText, title, subtitle, lede, showBotNames } = useRoutines(botId);
  return (
    <Page title={title} subtitle={subtitle}>
      <Note>{lede}</Note>
      <Button label="New routine" variant="primary" onPress={() => router.push({ pathname: "/routine-new", params: botId === undefined ? {} : { botId } })} />
      {empty ? <Note>{emptyText}</Note> : null}
      {groups.map((group) => (
        <BotRoutines key={group.bot.id} group={group} showName={showBotNames} />
      ))}
    </Page>
  );
}

function BotRoutines({ group, showName }: { group: RoutineGroup; showName: boolean }) {
  return (
    <View style={styles.group}>
      {showName ? <SectionTitle>{group.bot.name}</SectionTitle> : null}
      {group.cards.map((card) => (
        <RoutineCardView key={card.routine.id} routine={card.routine} />
      ))}
    </View>
  );
}

// One routine: its schedule and choices, when it runs next, its last run, and its buttons.
function RoutineCardView({ routine }: { routine: Routine }) {
  const { colors } = useTheme();
  const card = useRoutineCard(routine);
  return (
    <View style={[styles.card, { borderColor: colors.border }]}>
      <View style={styles.titleLine}>
        <Text style={[styles.title, { color: colors.foreground }]}>{routine.name}</Text>
        {card.tag === undefined ? null : <Text style={[styles.tag, { color: colors.foreground, backgroundColor: colors.muted }]}>{card.tag}</Text>}
        {card.createdBy === undefined ? null : <Text style={[styles.tag, { color: colors.mutedForeground, borderColor: colors.border, borderWidth: 1 }]}>{card.createdBy}</Text>}
      </View>
      <CardLines card={card} />
      <RoutineButtons routine={routine} />
    </View>
  );
}

function CardLines({ card }: { card: RoutineCard }) {
  const { colors } = useTheme();
  const lines = card.lastRun === undefined ? [card.schedule, card.details, card.next] : [card.schedule, card.details, card.next, card.lastRun];
  return (
    <View>
      {lines.map((line) => (
        <Text key={line} style={[styles.small, { color: colors.mutedForeground }]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

// Pause or Resume unless finished, Run now, Edit, and History.
function RoutineButtons({ routine }: { routine: Routine }) {
  const { pause, pauseLabel, runNow, error, canRunNow } = useRoutineActions(routine);
  return (
    <>
      <View style={styles.buttons}>
        {pauseLabel !== undefined && <Button label={pauseLabel} disabled={pause.busy} onPress={() => void pause.run()} />}
        <Button label="Run now" disabled={!canRunNow || runNow.busy} onPress={() => void runNow.run()} />
        <Button label="Edit" onPress={() => router.push({ pathname: "/routine-edit/[routineId]", params: { routineId: routine.id } })} />
        <Button label="History" onPress={() => router.push({ pathname: "/routine-runs/[routineId]", params: { routineId: routine.id } })} />
      </View>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[3] },
  card: { borderWidth: 1, borderRadius: radius.md, padding: space[3], gap: space[2] },
  titleLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space[2] },
  title: { fontFamily: fontFamilies.bodySemiBold, fontSize: 14 },
  tag: { fontFamily: fontFamilies.bodySemiBold, fontSize: 12, borderRadius: radius.md, paddingHorizontal: space[1], overflow: "hidden" },
  small: { fontFamily: fontFamilies.body, fontSize: 12 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
});
