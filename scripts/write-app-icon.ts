// Draws an app's icon files from the one drawing in `packages/tokens`. The app's version picks the icon: stable,
// nightly, or preview. The files aren't committed, and each app's build runs this first.
//   node scripts/write-app-icon.ts <android|windows>
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildEdition } from "../packages/client-core/src/app-edition.ts";
import { APP_ICON_SCALE, type AppIconVariant, appIconSvg, notificationIconSvg } from "../packages/tokens/src/index.ts";

const ROOT = path.join(import.meta.dirname, "..");
const WINDOWS_APP = path.join(ROOT, "apps/windows");
const ANDROID_APP = path.join(ROOT, "apps/android");
const ANDROID_SIZE = "1024";
// The notification icon's side in pixels at each Android screen density.
const NOTIFICATION_SIZES = { mdpi: 24, hdpi: 36, xhdpi: 48, xxhdpi: 72, xxxhdpi: 96 } as const;
const NOTIFICATION_RES = path.join(ANDROID_APP, "modules/botsman-alerts/android/src/main/res");

function readJson(file: string): any {
  return JSON.parse(readFileSync(file, "utf8"));
}

// Tauri's icon command turns an SVG into PNG files, and into the .ico file Windows needs.
function drawFiles(svg: string, folder: string, ...options: string[]): void {
  const tauri = createRequire(path.join(WINDOWS_APP, "package.json")).resolve("@tauri-apps/cli/tauri.js");
  mkdirSync(folder, { recursive: true });
  const source = path.join(folder, "app-icon.svg");
  writeFileSync(source, svg);
  execFileSync(process.execPath, [tauri, "icon", source, "--output", folder, ...options], { cwd: WINDOWS_APP, stdio: "pipe" });
}

function writeWindowsIcon(): void {
  const { version } = readJson(path.join(WINDOWS_APP, "src-tauri/tauri.conf.json"));
  drawFiles(appIconSvg(buildEdition(version)), path.join(WINDOWS_APP, "src-tauri/icons"));
}

// Android takes the whole icon, a foreground layer it crops to the phone's icon shape, and the notification icon.
function writeAndroidIcon(): void {
  const edition = buildEdition(readJson(path.join(ANDROID_APP, "app.json")).expo.version);
  const folder = path.join(ANDROID_APP, "assets/generated");
  mkdirSync(folder, { recursive: true });
  const work = mkdtempSync(path.join(tmpdir(), "botsman-icon-"));
  try {
    for (const [name, scale] of [["icon", APP_ICON_SCALE.full], ["icon-foreground", APP_ICON_SCALE.androidForeground]] as const) {
      drawFiles(appIconSvg(edition, scale), path.join(work, name), "--png", ANDROID_SIZE);
      copyFileSync(path.join(work, name, `${ANDROID_SIZE}x${ANDROID_SIZE}.png`), path.join(folder, `${name}.png`));
    }
    writeNotificationIcon(edition, path.join(work, "notification"));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// The alerts module's notification icon, one file for each screen density, as the resource `botsman_notification`.
function writeNotificationIcon(edition: AppIconVariant, work: string): void {
  drawFiles(notificationIconSvg(edition), work, "--png", Object.values(NOTIFICATION_SIZES).join(","));
  for (const [density, size] of Object.entries(NOTIFICATION_SIZES)) {
    const folder = path.join(NOTIFICATION_RES, `drawable-${density}`);
    mkdirSync(folder, { recursive: true });
    copyFileSync(path.join(work, `${size}x${size}.png`), path.join(folder, "botsman_notification.png"));
  }
}

const app = process.argv[2];
if (app === "android") writeAndroidIcon();
else if (app === "windows") writeWindowsIcon();
else throw new Error("Usage: write-app-icon.ts <android|windows>");
