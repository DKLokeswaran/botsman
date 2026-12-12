import { useEffect, useState } from "react";
import { type DeviceStorage, loadThemeMode, saveThemeMode } from "../device-storage.ts";
import type { ThemeMode } from "../theme-mode.ts";

// This device's theme choice, read from its storage once, and the way to change and save it.
export function useThemeChoice(storage: DeviceStorage): [ThemeMode, (mode: ThemeMode) => void] {
  const [mode, setMode] = useState<ThemeMode>("system");
  useEffect(() => {
    void loadThemeMode(storage).then(setMode);
  }, [storage]);
  const choose = (next: ThemeMode) => {
    setMode(next);
    void saveThemeMode(storage, next);
  };
  return [mode, choose];
}
