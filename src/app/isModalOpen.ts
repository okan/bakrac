import { useRunStore } from "@/features/run";
import { useTabsStore } from "@/features/tabs";
import { useOverlayStore } from "./overlays";

// Keyboard and native menu events can arrive before the shell re-renders.
export function isModalOpen(): boolean {
  const { connections, variables, drawer, saveDraft } = useOverlayStore.getState();
  return (
    connections ||
    variables ||
    drawer ||
    saveDraft !== null ||
    useRunStore.getState().pending !== null ||
    useTabsStore.getState().pendingCloseId !== null
  );
}
