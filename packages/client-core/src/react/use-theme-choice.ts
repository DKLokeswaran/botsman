import { useEffect, useState } from "react";
import { type DeviceStorage, loadThemeMode, saveThemeMode, themeModeNow } from "../device-storage.ts";
import type { ThemeMode } from "../theme-mode.ts";

// This device's theme choice, read from its storage once, and the way to change and save it. A storage that reads at
// once gives the first draw the saved choice.
export function useThemeChoice(storage: DeviceStorage): [ThemeMode, (mode: ThemeMode) => void] {
  const [mode, setMode] = useState(() => themeModeNow(storage));
  useEffect(() => {
    void loadThemeMode(storage).then(setMode);
  }, [storage]);
  const choose = (next: ThemeMode) => {
    setMode(next);
    void saveThemeMode(storage, next);
  };
  return [mode, choose];
}
