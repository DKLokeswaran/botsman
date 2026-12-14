import { opensOutside } from "@botsman/client-core";
import { createContext, type ReactNode, useContext } from "react";

// How the shell opens a link: the default browser on Windows, a new tab on the dashboard.
export const OpenLinkContext = createContext<(url: string) => void>(() => undefined);

export function useOpenLink(): (url: string) => void {
  return useContext(OpenLinkContext);
}

// A web or mail link opens in the browser or mail app. Any other link does nothing. The link has no address of its
// own, so no click, middle-click, or menu can take the app's window away; hovering shows where it goes.
export function OutsideLink({ href, className, children }: { href?: string; className?: string; children?: ReactNode }) {
  const openLink = useOpenLink();
  const open = () => {
    if (href !== undefined && opensOutside(href)) openLink(href);
  };
  return (
    <a role="link" tabIndex={0} title={href} className={`cursor-pointer ${className ?? ""}`} onClick={open} onKeyDown={(event) => event.key === "Enter" && open()}>
      {children}
    </a>
  );
}
