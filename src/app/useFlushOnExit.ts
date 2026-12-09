import { useEffect } from "react";
import { isTauri, onQuitRequested } from "@/platform/backend";

export function useFlushOnExit(flush: () => Promise<void>): void {
  useEffect(() => {
    const flushNow = () => void flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushNow();
    };
    window.addEventListener("beforeunload", flushNow);
    window.addEventListener("pagehide", flushNow);
    document.addEventListener("visibilitychange", onVisibility);
    const unlisteners: Array<() => void> = [];
    let disposed = false;
    const keep = (u: () => void) => {
      if (disposed) u();
      else unlisteners.push(u);
    };
    // ⌘Q bypasses window events entirely; the backend asks us to save first.
    void onQuitRequested(() => flush()).then(keep);
    if (isTauri) {
      void import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
        getCurrentWindow()
          .onCloseRequested(() => flush())
          .then(keep),
      );
    }
    return () => {
      disposed = true;
      window.removeEventListener("beforeunload", flushNow);
      window.removeEventListener("pagehide", flushNow);
      document.removeEventListener("visibilitychange", onVisibility);
      unlisteners.forEach((u) => u());
    };
  }, [flush]);
}
