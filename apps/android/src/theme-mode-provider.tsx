import { useThemeChoice } from "@botsman/client-core/react";
import type { ReactNode } from "react";
import { secureStorage } from "./environment";
import { ThemeModeContext } from "./theme";

// Holds this phone's theme choice, kept in the phone's storage.
export function ThemeModeProvider({ children }: { children: ReactNode }) {
  return <ThemeModeContext.Provider value={useThemeChoice(secureStorage)}>{children}</ThemeModeContext.Provider>;
}
