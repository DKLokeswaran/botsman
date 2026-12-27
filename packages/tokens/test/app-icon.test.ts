import { expect, test } from "vitest";
import { APP_ICON_SCALE, type AppIconVariant, appIconSvg, notificationIconSvg, palettes } from "../src/index.ts";

const { primary, blue } = palettes.dark;

test.each<[AppIconVariant, string, string]>([
  ["stable", primary, blue],
  ["nightly", primary, blue],
  ["preview", blue, primary],
])("the %s icon has its own colour", (variant, colour, otherColour) => {
  expect(appIconSvg(variant)).toContain(colour);
  expect(appIconSvg(variant)).not.toContain(otherColour);
});

test("a nightly's icon differs from the stable one", () => {
  expect(appIconSvg("nightly")).not.toBe(appIconSvg("stable"));
});

test("Android's foreground layer keeps the drawing in the middle two thirds", () => {
  expect(appIconSvg("stable")).toContain('transform="translate(0 0) scale(1)"');
  expect(appIconSvg("stable", APP_ICON_SCALE.androidForeground)).toMatch(/translate\(16\.6\d* 16\.6\d*\) scale\(0\.6\d*\)/);
});

test("the notification icon is one colour on nothing, so Android can draw its shape", () => {
  const svg = notificationIconSvg("stable");
  expect(svg).not.toContain(primary);
  expect(svg).not.toContain(palettes.dark.background);
  expect(svg).toContain('mask="url(#shape)"');
  expect(notificationIconSvg("nightly")).not.toBe(svg);
  expect(notificationIconSvg("preview")).toBe(svg);
});
