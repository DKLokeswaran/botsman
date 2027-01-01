import { useIsFocused } from "expo-router";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

// Whether the owner sees this screen: no other screen is open over it, and Botsman is the app on the phone's screen.
export function useScreenInFront(): boolean {
  const screenShown = useIsFocused();
  const appActive = useSyncExternalStore(subscribe, isActive);
  return screenShown && appActive;
}

function isActive(): boolean {
  return AppState.currentState === "active";
}

function subscribe(listener: () => void): () => void {
  const subscription = AppState.addEventListener("change", listener);
  return () => subscription.remove();
}
