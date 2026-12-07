import { useRoutine } from "@botsman/client-core/react";
import { useLocalSearchParams } from "expo-router";
import { RoutineForm, RoutineTools } from "../../src/routines/routine-form";
import { Note, Page } from "../../src/ui/page";

// A saved routine's form, with Pause, Run now, History, and Delete.
export default function EditRoutineScreen() {
  const { routineId } = useLocalSearchParams<{ routineId: string }>();
  const routine = useRoutine(routineId);
  if (routine === undefined)
    return (
      <Page title="Edit routine">
        <Note>That routine is gone.</Note>
      </Page>
    );
  return (
    <Page title="Edit routine" subtitle={routine.name}>
      <RoutineForm key={routine.id} routine={routine} botId={routine.botId} />
      <RoutineTools routine={routine} />
    </Page>
  );
}
