import { FREQUENCIES, ROUTINE_TEMPLATES, type Routine, WEEK_DAYS } from "@botsman/client-core";
import { useDeleteRoutine, useRoutineActions, useRoutineForm } from "@botsman/client-core/react";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { fontFamilies, radius, space, useTheme } from "../theme";
import { Button } from "../ui/button";
import { Field } from "../ui/field";
import { ErrorText, Note, Segmented, ToggleRow } from "../ui/page";

type Form = ReturnType<typeof useRoutineForm>;

// The new or edit routine form. Saving goes back to where the owner came from.
export function RoutineForm({ routine, botId }: { routine: Routine | undefined; botId: string | undefined }) {
  const form = useRoutineForm(routine, botId, () => router.back());
  const { draft, change } = form;
  return (
    <>
      {form.isNew ? <Templates form={form} /> : null}
      <BotChoice form={form} />
      <Field label="Name" value={draft.name} maxLength={form.limits.name} autoCapitalize="sentences" onChangeText={(name) => change({ name })} />
      <Field
        label="Instructions"
        value={draft.prompt}
        maxLength={form.limits.prompt}
        multiline
        autoCapitalize="sentences"
        autoCorrect
        hint="Each run starts fresh, with only these instructions. Its final reply is posted into the bot's chat."
        onChangeText={(prompt) => change({ prompt })}
      />
      <ScheduleFields form={form} />
      <ToggleRow title="Alert" detail="Every result posts into the bot's chat. The alert also notifies you on your devices." on={draft.alert} onChange={(alert) => change({ alert })} />
      <ToggleRow title="Load the memory files" detail="Off runs with the instructions only. On also loads the four memory files." on={draft.memory} onChange={(memory) => change({ memory })} />
      {form.saveHint === undefined ? null : <Note>{form.saveHint}</Note>}
      <ErrorText>{form.save.error}</ErrorText>
      <Button label="Save" variant="primary" disabled={!form.canSave} onPress={() => void form.save.run()} />
    </>
  );
}

function Templates({ form }: { form: Form }) {
  return (
    <View style={styles.wrap}>
      {ROUTINE_TEMPLATES.map((template) => (
        <Button key={template.id} label={template.name} onPress={() => form.template(template.id)} />
      ))}
    </View>
  );
}

// The bot a new routine runs on. A saved routine keeps its bot.
function BotChoice({ form }: { form: Form }) {
  if (!form.isNew) return null;
  return (
    <View accessibilityLabel="Bot" style={styles.wrap}>
      {form.bots.map((bot) => (
        <Button key={bot.id} label={bot.name} variant={bot.id === form.draft.botId ? "primary" : "ghost"} onPress={() => form.change({ botId: bot.id })} />
      ))}
    </View>
  );
}

// How often, the time, the days or date, or a cron expression, and when it runs next.
function ScheduleFields({ form }: { form: Form }) {
  const { colors } = useTheme();
  const { draft, change } = form;
  return (
    <View style={styles.schedule}>
      {draft.cronOn ? (
        <Field label="Cron expression" maxLength={form.limits.cron} value={draft.cron} hint="Minute, hour, day of month, month, day of week. This expression is what gets saved." onChangeText={(cron) => change({ cron })} />
      ) : (
        <PlainSchedule form={form} />
      )}
      <Text accessibilityLiveRegion="polite" style={[styles.small, { color: colors.mutedForeground }]}>
        {form.preview}
      </Text>
      <Button label={draft.cronOn ? "Hide cron" : "Advanced: cron"} variant="text" onPress={form.toggleCron} />
      <Field label="Time zone" maxLength={form.limits.timeZone} value={draft.timeZone} hint="Times are on this clock. New routines start with this phone's time zone." onChangeText={(timeZone) => change({ timeZone })} />
    </View>
  );
}

function PlainSchedule({ form }: { form: Form }) {
  const { draft, change } = form;
  return (
    <>
      <Segmented label="How often" options={FREQUENCIES} value={draft.frequency} onChange={(frequency) => change({ frequency })} />
      <Field label="Time" placeholder="HH:MM" keyboardType="numbers-and-punctuation" maxLength={5} value={draft.time} onChangeText={(time) => change({ time })} />
      {draft.frequency === "weekly" ? <DayPicker form={form} /> : null}
      {draft.frequency === "once" ? <Field label="Date" placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" maxLength={10} value={draft.date} onChangeText={(date) => change({ date })} /> : null}
    </>
  );
}

function DayPicker({ form }: { form: Form }) {
  const { colors } = useTheme();
  return (
    <View accessibilityLabel="Days" style={styles.days}>
      {WEEK_DAYS.map((entry) => {
        const on = form.draft.days.includes(entry.day);
        return (
          <Pressable
            key={entry.day}
            accessibilityRole="button"
            accessibilityLabel={entry.short}
            accessibilityState={{ selected: on }}
            onPress={() => form.toggleDay(entry.day)}
            style={[styles.day, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : "transparent" }]}
          >
            <Text style={[styles.dayText, { color: on ? colors.primaryForeground : colors.foreground }]}>{entry.letter}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// A saved routine's other buttons: Pause or Resume, Run now, History, and Delete.
export function RoutineTools({ routine }: { routine: Routine }) {
  const { pause, runNow, error, canRunNow } = useRoutineActions(routine);
  return (
    <>
      <View style={styles.wrap}>
        <Button label={routine.status === "paused" ? "Resume" : "Pause"} disabled={pause.busy} onPress={() => void pause.run()} />
        <Button label="Run now" disabled={!canRunNow || runNow.busy} onPress={() => void runNow.run()} />
        <Button label="History" onPress={() => router.push({ pathname: "/routine-runs/[routineId]", params: { routineId: routine.id } })} />
      </View>
      <ErrorText>{error}</ErrorText>
      <DeleteRoutine routine={routine} />
    </>
  );
}

function DeleteRoutine({ routine }: { routine: Routine }) {
  const { colors } = useTheme();
  const { asking, setAsking, question, remove, busy, error } = useDeleteRoutine(routine, () => router.back());
  if (!asking) return <Button label="Delete routine" variant="danger" onPress={() => setAsking(true)} />;
  return (
    <View style={[styles.confirm, { borderColor: colors.destructive }]}>
      <Note>{question}</Note>
      <ErrorText>{error}</ErrorText>
      <View style={styles.wrap}>
        <Button label="Delete" variant="danger" disabled={busy} onPress={remove} />
        <Button label="Cancel" variant="text" onPress={() => setAsking(false)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  schedule: { gap: space[3] },
  small: { fontFamily: fontFamilies.body, fontSize: 12 },
  days: { flexDirection: "row", gap: space[1] },
  day: { width: 40, height: 40, borderWidth: 1, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  dayText: { fontFamily: fontFamilies.bodySemiBold, fontSize: 14 },
  confirm: { borderWidth: 1, borderRadius: radius.md, padding: space[3], gap: space[2] },
});
