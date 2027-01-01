import { useEffect } from "react";
import { useRunStore } from "@/features/run";
import { useTabsStore } from "@/features/tabs";
import { useOverlayStore } from "./overlays";

export function useStopOnEscape(): void {
  const running = useRunStore((s) => s.running);
  const pending = useRunStore((s) => s.pending !== null);
  const closing = useTabsStore((s) => s.pendingCloseId !== null);
  const overlayOpen = useOverlayStore((s) => s.connections || s.variables || s.drawer || s.saveDraft !== null);
  useEffect(() => {
    if (!running || pending || overlayOpen || closing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) useRunStore.getState().stop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, pending, overlayOpen, closing]);
}
