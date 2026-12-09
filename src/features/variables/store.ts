import { create } from "zustand";
import { persisted } from "@/platform/persist";
import { removeConnectionOverrides } from "./variables";
import type { Variable } from "./types";

interface VariablesState {
  variables: Variable[];
  setVariables(variables: Variable[]): void;
  removeConnectionOverrides(connectionId: string): void;
}

export const useVariablesStore = create<VariablesState>()((set) => ({
  variables: [],
  setVariables: (variables) => set({ variables }),
  removeConnectionOverrides: (connectionId) =>
    set((s) => ({ variables: removeConnectionOverrides(s.variables, connectionId) })),
}));

const persistence = persisted(useVariablesStore, { variables: [] as Variable[] });

export const hydrateVariables = () => persistence.hydrate();
