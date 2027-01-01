import { useSyncExternalStore } from "react";

// Whether the owner is using this window. A minimised, hidden, or background window or tab has no focus.
export function useWindowFocus(): boolean {
  return useSyncExternalStore(subscribe, hasFocus);
}

function hasFocus(): boolean {
  return document.hasFocus();
}

function subscribe(listener: () => void): () => void {
  window.addEventListener("focus", listener);
  window.addEventListener("blur", listener);
  return () => {
    window.removeEventListener("focus", listener);
    window.removeEventListener("blur", listener);
  };
}
