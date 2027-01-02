import { useEffect } from "react";
import { useRunStore } from "@/features/run";
import { isModalOpen } from "./isModalOpen";

export function useStopOnEscape(): void {
  const running = useRunStore((s) => s.running);
  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || isModalOpen()) return;
      useRunStore.getState().stop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running]);
}
