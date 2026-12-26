import { type AppController, dashboardEdition } from "@botsman/client-core";
import { useStore } from "@botsman/client-core/react";
import { appIconSvg } from "@botsman/tokens";
import { useEffect } from "react";
import type { Platform } from "./platform.ts";

// Gives the dashboard's browser tab the icon of the server that served it. The Windows app's icon is built in.
export function useTabIcon(app: AppController, kind: Platform["kind"]): void {
  const health = useStore(app.serverHealth);
  const edition = kind === "web" && health !== undefined ? dashboardEdition(health) : undefined;
  useEffect(() => {
    if (edition === undefined) return;
    const link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.href = `data:image/svg+xml,${encodeURIComponent(appIconSvg(edition))}`;
    document.head.append(link);
    return () => link.remove();
  }, [edition]);
}
