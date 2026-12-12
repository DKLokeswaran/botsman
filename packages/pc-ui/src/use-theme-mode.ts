import { resolveTheme, type ThemeMode } from "@botsman/client-core";
import { useThemeChoice } from "@botsman/client-core/react";
import { useEffect } from "react";
import { browserStorage } from "./browser-storage.ts";

const DARK_QUERY = "(prefers-color-scheme: dark)";

// The theme choice for this device, kept in the window's storage, and applied to the page as `data-theme`, following
// the system's light or dark setting when the choice is System.
export function useThemeMode(): [ThemeMode, (mode: ThemeMode) => void] {
  const [mode, choose] = useThemeChoice(browserStorage);
  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const apply = () => (document.documentElement.dataset.theme = resolveTheme(mode, query.matches));
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [mode]);
  return [mode, choose];
}
