import type { Variable } from "./types";
import { VARIABLE_NAME } from "@/core/placeholders";

export function resolveValues(vars: readonly Variable[], connectionId: string | null): Map<string, string> {
  const out = new Map<string, string>();
  for (const v of vars) {
    if (!VARIABLE_NAME.test(v.name)) continue;
    const override = connectionId ? v.overrides?.[connectionId] : undefined;
    out.set(v.name, override !== undefined && override !== "" ? override : v.value);
  }
  return out;
}

/** `override` is the active connection's value; "" means "use the default". */
export interface VariableEdit {
  id: string;
  name: string;
  value: string;
  override: string;
}

/** Overrides for connections other than the active one are kept untouched. */
export function applyVariableEdits(
  previous: readonly Variable[],
  edits: readonly VariableEdit[],
  activeId: string | null,
): Variable[] {
  const byId = new Map(previous.map((v) => [v.id, v]));
  return edits.map((e) => {
    const overrides = { ...(byId.get(e.id)?.overrides ?? {}) };
    if (activeId) {
      if (e.override) overrides[activeId] = e.override;
      else delete overrides[activeId];
    }
    return {
      id: e.id,
      name: e.name.trim(),
      value: e.value,
      ...(Object.keys(overrides).length ? { overrides } : {}),
    };
  });
}

export function removeConnectionOverrides(vars: readonly Variable[], connectionId: string): Variable[] {
  return vars.map((v) => {
    if (!v.overrides || !(connectionId in v.overrides)) return v;
    const rest = Object.fromEntries(Object.entries(v.overrides).filter(([id]) => id !== connectionId));
    const next: Variable = { id: v.id, name: v.name, value: v.value };
    if (Object.keys(rest).length) next.overrides = rest;
    return next;
  });
}
