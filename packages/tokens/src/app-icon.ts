import { palettes } from "./palettes.ts";

// Which Botsman an icon stands for. A preview app sits next to the real one, so it has its own colour. A nightly
// replaces the stable app, so it keeps the colour and adds a moon.
export type AppIconVariant = "stable" | "nightly" | "preview";

// How much of the icon's side the drawing fills. Android shows the middle two thirds of its foreground layer and cuts
// off the rest.
export const APP_ICON_SCALE = { full: 1, androidForeground: 2 / 3 } as const;

const { background, foreground, primary, blue } = palettes.dark;
const BOT_COLOUR: Record<AppIconVariant, string> = { stable: primary, nightly: primary, preview: blue };

// A bot in a cricket cap, with three stumps for legs, on a 100 by 100 grid.
function bot(colour: string): string {
  return [
    `<path d="M46.25 14h3.5v14h-3.5z" fill="${foreground}"/>`,
    `<circle cx="48" cy="13" r="4" fill="${foreground}"/>`,
    `<path d="M26 47V46A22 20 0 0 1 70 42H81V47Z" fill="${colour}"/>`,
    `<rect x="26" y="50" width="44" height="22" rx="4" fill="${colour}"/>`,
    `<path d="M33 55h10v11h-10zM53 55h10v11h-10z" fill="${background}"/>`,
    `<path d="M29 75h8v14h-8zM44 75h8v14h-8zM59 75h8v14h-8z" fill="${colour}" fill-opacity="0.62"/>`,
  ].join("");
}

// A crescent at the bottom right, with a gap of background around it. It stays inside the circle some phones crop to.
const MOON = [
  `<circle cx="74" cy="73" r="15" fill="${background}"/>`,
  `<path d="M72.8 61.06A12 12 0 1 0 85.13 77.5A10.32 10.32 0 0 1 72.8 61.06Z" fill="${foreground}"/>`,
].join("");

// The app icon as an SVG image. Every icon file and the dashboard's tab icon come from this drawing.
export function appIconSvg(variant: AppIconVariant, scale: number = APP_ICON_SCALE.full): string {
  const margin = (100 - 100 * scale) / 2;
  const drawing = bot(BOT_COLOUR[variant]) + (variant === "nightly" ? MOON : "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M0 0h100v100H0z" fill="${background}"/><g transform="translate(${margin} ${margin}) scale(${scale})">${drawing}</g></svg>`;
}
