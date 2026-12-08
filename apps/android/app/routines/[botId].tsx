import { useLocalSearchParams } from "expo-router";
import { RoutineListScreen } from "../../src/routines/routine-list";

// One bot's routines.
export default function BotRoutinesScreen() {
  const { botId } = useLocalSearchParams<{ botId: string }>();
  return <RoutineListScreen botId={botId} />;
}
