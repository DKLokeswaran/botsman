export type Palette = {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  popover: string;
  popoverForeground: string;
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  muted: string;
  mutedForeground: string;
  accent: string;
  accentForeground: string;
  destructive: string;
  destructiveForeground: string;
  border: string;
  input: string;
  ring: string;
  green: string;
  cyan: string;
  blue: string;
  mint: string;
  magenta: string;
  // Dims the screen behind a dialog or sheet.
  backdrop: string;
};

export type ThemeName = "dark" | "light";

// Dark is the Zoetrik palette. Light is its Drafting Table scheme.
export const palettes: Record<ThemeName, Palette> = {
  dark: {
    background: "#000000",
    foreground: "#ffffff",
    card: "#111111",
    cardForeground: "#ffffff",
    popover: "#111111",
    popoverForeground: "#ffffff",
    primary: "#ffa41c",
    primaryForeground: "#000000",
    secondary: "#171717",
    secondaryForeground: "#ffffff",
    muted: "#171717",
    mutedForeground: "#999999",
    accent: "#171717",
    accentForeground: "#ffffff",
    destructive: "#f87171",
    destructiveForeground: "#000000",
    border: "#262626",
    input: "#262626",
    ring: "#ffa41c",
    green: "#71ff19",
    cyan: "#19f2ff",
    blue: "#0099ff",
    mint: "#78facb",
    magenta: "#c8287f",
    backdrop: "rgba(0, 0, 0, 0.5)",
  },
  light: {
    background: "#f2f0eb",
    foreground: "#111111",
    card: "#e8e5de",
    cardForeground: "#111111",
    popover: "#e8e5de",
    popoverForeground: "#111111",
    primary: "#d9480f",
    primaryForeground: "#ffffff",
    secondary: "#dedcd7",
    secondaryForeground: "#111111",
    muted: "#dedcd7",
    mutedForeground: "#595856",
    accent: "#dedcd7",
    accentForeground: "#111111",
    destructive: "#dc2626",
    destructiveForeground: "#ffffff",
    border: "#d4d0c6",
    input: "#d4d0c6",
    ring: "#d9480f",
    green: "#146b12",
    cyan: "#0b6e78",
    blue: "#1f6fe0",
    mint: "#0f6b52",
    magenta: "#a01f66",
    backdrop: "rgba(0, 0, 0, 0.5)",
  },
};
