import { type AppController, type AppEdition, dashboardEdition } from "@botsman/client-core";
import { useStore } from "@botsman/client-core/react";
import { appIconSvg } from "@botsman/tokens";
import { useEffect, useState } from "react";
import type { Platform } from "./platform.ts";

// The side, in pixels, of the icon drawn for the dashboard's notifications.
const NOTIFICATION_ICON_SIZE = 192;

// The edition of the server that served the dashboard, once it answers. The Windows app's icon is built in, so it has none.
function useDashboardEdition(app: AppController, kind: Platform["kind"]): AppEdition | undefined {
  const health = useStore(app.serverHealth);
  return kind === "web" && health !== undefined ? dashboardEdition(health) : undefined;
}

const iconAddress = (edition: AppEdition) => `data:image/svg+xml,${encodeURIComponent(appIconSvg(edition))}`;

// Gives the dashboard's browser tab the icon of the server that served it.
export function useTabIcon(app: AppController, kind: Platform["kind"]): void {
  const edition = useDashboardEdition(app, kind);
  useEffect(() => {
    if (edition === undefined) return;
    const link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.href = iconAddress(edition);
    document.head.append(link);
    return () => link.remove();
  }, [edition]);
}

// The same icon for the dashboard's notifications, as a PNG, since not every browser shows an SVG one. Undefined until
// it is drawn, and in the Windows app, which notifies from Rust.
export function useNotificationIcon(app: AppController, kind: Platform["kind"]): string | undefined {
  const edition = useDashboardEdition(app, kind);
  const [icon, setIcon] = useState<string>();
  useEffect(() => {
    if (edition !== undefined) void drawPng(iconAddress(edition)).then(setIcon);
  }, [edition]);
  return icon;
}

async function drawPng(address: string): Promise<string> {
  const image = new Image();
  image.src = address;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = NOTIFICATION_ICON_SIZE;
  canvas.getContext("2d")!.drawImage(image, 0, 0, NOTIFICATION_ICON_SIZE, NOTIFICATION_ICON_SIZE);
  return canvas.toDataURL("image/png");
}
