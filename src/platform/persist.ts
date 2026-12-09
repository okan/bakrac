import type { StoreApi } from "zustand";
import { readKey, saveKey } from "./storage";

/**
 * Fields are named exactly like their storage keys. A sanitizer, when given, returns undefined for
 * damaged data, which then falls back to the default. After hydration a key is written whenever
 * its value changes by reference; hydration itself never writes.
 */
export function persisted<S extends object, K extends keyof S & string>(
  store: StoreApi<S>,
  defaults: Pick<S, K>,
  sanitize: Partial<{ [P in K]: (stored: unknown) => S[P] | undefined }> = {},
) {
  const keys = Object.keys(defaults) as K[];
  let unsubscribe: (() => void) | null = null;
  return {
    async hydrate() {
      const loaded = await Promise.all(
        keys.map(async (key) => {
          const stored = await readKey<unknown>(key);
          const clean = sanitize[key];
          const value = clean ? clean(stored) : (stored as S[K] | undefined);
          return [key, value ?? defaults[key]] as const;
        }),
      );
      // Dropped only now, so a hydration still loading (StrictMode boots twice) neither writes nor leaks a listener.
      unsubscribe?.();
      unsubscribe = null;
      store.setState(Object.fromEntries(loaded) as unknown as Partial<S>);
      unsubscribe = store.subscribe((state, prev) => {
        for (const key of keys) {
          if (state[key] !== prev[key]) void saveKey(key, state[key]);
        }
      });
    },
  };
}
