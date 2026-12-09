import { useConnectionsStore } from "@/features/connections";
import { useVariablesStore } from "@/features/variables";

export function linkStores(): () => void {
  return useConnectionsStore.subscribe((state, prev) => {
    for (const { id } of prev.connections) {
      if (state.connections.some((c) => c.id === id)) continue;
      const { variables } = useVariablesStore.getState();
      if (variables.some((v) => v.overrides && id in v.overrides))
        useVariablesStore.getState().removeConnectionOverrides(id);
    }
  });
}
