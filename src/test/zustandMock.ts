// From Zustand's Vitest recipe; setup.ts puts these in place of the real `create` and
// `createStore`, so every store made while testing can be reset after each test.
import { vi } from "vitest";
import type * as ZustandExportedTypes from "zustand";

const { create: actualCreate, createStore: actualCreateStore } =
  await vi.importActual<typeof ZustandExportedTypes>("zustand");

const resetFns = new Set<() => void>();

export function resetAllStores() {
  resetFns.forEach((reset) => reset());
}

export const create = (<T>(stateCreator?: ZustandExportedTypes.StateCreator<T, [], []>) => {
  const register = (store: ZustandExportedTypes.UseBoundStore<ZustandExportedTypes.StoreApi<T>>) => {
    const initialState = store.getInitialState();
    resetFns.add(() => store.setState(initialState, true));
    return store;
  };
  // `create<T>()(creator)` is the curried form.
  return stateCreator
    ? register(actualCreate(stateCreator))
    : (creator: ZustandExportedTypes.StateCreator<T, [], []>) => register(actualCreate(creator));
}) as typeof ZustandExportedTypes.create;

export const createStore = (<T>(stateCreator?: ZustandExportedTypes.StateCreator<T, [], []>) => {
  const register = (store: ZustandExportedTypes.StoreApi<T>) => {
    const initialState = store.getInitialState();
    resetFns.add(() => store.setState(initialState, true));
    return store;
  };
  return stateCreator
    ? register(actualCreateStore(stateCreator))
    : (creator: ZustandExportedTypes.StateCreator<T, [], []>) => register(actualCreateStore(creator));
}) as typeof ZustandExportedTypes.createStore;
