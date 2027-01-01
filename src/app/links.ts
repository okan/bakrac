import { useConnectionsStore } from "@/features/connections";
import { useRunStore } from "@/features/run";
import { useTabsStore } from "@/features/tabs";
import { useVariablesStore } from "@/features/variables";

export function linkStores(): () => void {
  const unlinkConnections = useConnectionsStore.subscribe((state, prev) => {
    for (const { id } of prev.connections) {
      if (state.connections.some((c) => c.id === id)) continue;
      const { variables } = useVariablesStore.getState();
      if (variables.some((v) => v.overrides && id in v.overrides))
        useVariablesStore.getState().removeConnectionOverrides(id);
    }
  });
  const unlinkRun = useRunStore.subscribe((state, prev) => {
    if (!state.runningTabId || state.blocks === prev.blocks) return;
    useTabsStore.getState().setResults(state.runningTabId, state.blocks);
  });
  return () => {
    unlinkConnections();
    unlinkRun();
  };
}
