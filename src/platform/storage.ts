import { isTauri } from "./backend";

interface Backend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

async function createBackend(): Promise<Backend> {
  if (isTauri) {
    const { LazyStore } = await import("@tauri-apps/plugin-store");
    const store = new LazyStore("state.json", { autoSave: 300 });
    return {
      get: (key) => store.get(key),
      set: (key, value) => store.set(key, value),
    };
  }
  const prefix = "bakrac:";
  return {
    get: (key) => {
      try {
        const raw = localStorage.getItem(prefix + key);
        return Promise.resolve(raw === null ? undefined : (JSON.parse(raw) as unknown));
      } catch {
        return Promise.resolve(undefined);
      }
    },
    set: (key, value) => {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(value));
      } catch {
        /* ignore */
      }
      return Promise.resolve();
    },
  };
}

let backendPromise: Promise<Backend> | null = null;
function backend() {
  backendPromise ??= createBackend();
  return backendPromise;
}

/** The value is cast, not checked: the caller validates its shape. */
export async function readKey<T>(key: string): Promise<T | undefined> {
  return (await (await backend()).get(key)) as T | undefined;
}

export async function saveKey(key: string, value: unknown): Promise<void> {
  await (await backend()).set(key, value);
}

/** Call `flush()` when the window is closing or hidden; a value still waiting out `delay` would be lost. */
export function makeDebouncedSaver<T>(key: string, delay = 100) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: T | undefined;
  const flush = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending === undefined) return;
    const v = pending;
    pending = undefined;
    await saveKey(key, v);
  };
  return {
    save(value: T) {
      pending = value;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), delay);
    },
    flush,
  };
}
