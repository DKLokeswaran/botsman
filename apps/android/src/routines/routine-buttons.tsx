import type { Routine } from "@botsman/client-core";
import { useRoutineActions } from "@botsman/client-core/react";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { space } from "../theme";
import { Button } from "../ui/button";
import { ErrorText } from "../ui/page";

// A routine's buttons: Pause or Resume unless finished, Run now, Edit when `withEdit`, and History.
export function RoutineButtons({ routine, withEdit }: { routine: Routine; withEdit: boolean }) {
  const { pause, pauseLabel, runNow, error, canRunNow } = useRoutineActions(routine);
  return (
    <>
      <View style={styles.buttons}>
        {pauseLabel !== undefined && <Button label={pauseLabel} disabled={pause.busy} onPress={() => void pause.run()} />}
        <Button label="Run now" disabled={!canRunNow || runNow.busy} onPress={() => void runNow.run()} />
        {withEdit && <Button label="Edit" onPress={() => router.push({ pathname: "/routine-edit/[routineId]", params: { routineId: routine.id } })} />}
        <Button label="History" onPress={() => router.push({ pathname: "/routine-runs/[routineId]", params: { routineId: routine.id } })} />
      </View>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
});
