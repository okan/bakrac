import { useEffect } from "react";
import { useRunStore } from "@/features/run";
import { useOverlayStore } from "./overlays";

export function useStopOnEscape(): void {
  const running = useRunStore((s) => s.running);
  const pending = useRunStore((s) => s.pending !== null);
  const overlayOpen = useOverlayStore((s) => s.connections || s.variables || s.drawer || s.saveDraft !== null);
  useEffect(() => {
    if (!running || pending || overlayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) useRunStore.getState().stop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, pending, overlayOpen]);
}
