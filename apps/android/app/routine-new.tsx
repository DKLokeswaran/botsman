import { useLocalSearchParams } from "expo-router";
import { RoutineForm } from "../src/routines/routine-form";
import { Page } from "../src/ui/page";

// A new routine, on the bot it was opened from, or on the main bot.
export default function NewRoutineScreen() {
  const { botId } = useLocalSearchParams<{ botId?: string }>();
  return (
    <Page title="New routine" subtitle="Runs a prompt on a schedule">
      <RoutineForm routine={undefined} botId={botId} />
    </Page>
  );
}
