// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { useConnectionsStore, type Connection } from "@/features/connections";
import { useVariablesStore, type Variable } from "@/features/variables";
import { linkStores } from "./links";

const conn = (id: string): Connection => ({ id, name: id, url: `http://${id}:9200`, authType: "none" });

function setup() {
  useConnectionsStore.setState({ connections: [conn("a"), conn("b"), conn("c")], activeConnectionId: "a" });
  useVariablesStore.setState({
    variables: [
      { id: "1", name: "index", value: "products", overrides: { a: "orders", b: "orders-v2" } },
      { id: "2", name: "size", value: "3" },
    ],
  });
}

describe("linkStores", () => {
  it("drops the overrides of a removed connection and keeps the others", () => {
    setup();
    const unlink = linkStores();
    useConnectionsStore.getState().remove("b");
    expect(useVariablesStore.getState().variables).toEqual([
      { id: "1", name: "index", value: "products", overrides: { a: "orders" } },
      { id: "2", name: "size", value: "3" },
    ] satisfies Variable[]);
    unlink();
  });

  it("leaves the variables alone when the removed connection had no overrides", () => {
    setup();
    const unlink = linkStores();
    const before = useVariablesStore.getState().variables;
    useConnectionsStore.getState().remove("c");
    expect(useVariablesStore.getState().variables).toBe(before);
    unlink();
  });

  it("stops removing overrides once unlinked", () => {
    setup();
    const unlink = linkStores();
    unlink();
    const before = useVariablesStore.getState().variables;
    useConnectionsStore.getState().remove("b");
    expect(useVariablesStore.getState().variables).toBe(before);
  });
});
