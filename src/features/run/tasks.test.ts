import { describe, expect, it } from "vitest";
import { cancellableTaskIds } from "./tasks";

const tasks = {
  nodes: {
    n1: {
      tasks: {
        "n1:7": { cancellable: true, headers: { "X-Opaque-Id": "r1" } },
        // A slice of n1:7; cancelling the parent ends it.
        "n1:8": { cancellable: true, parent_task_id: "n1:7", headers: { "X-Opaque-Id": "r1" } },
        "n1:9": { cancellable: false, headers: { "X-Opaque-Id": "r1" } },
        "n1:10": { cancellable: true, headers: { "X-Opaque-Id": "other" } },
      },
    },
    n2: { tasks: { "n2:3": { cancellable: true, headers: { "X-Opaque-Id": "r1" } }, "n2:4": { cancellable: true } } },
  },
};

describe("cancellableTaskIds", () => {
  it("finds the cancellable top-level tasks of one request on every node", () => {
    expect(cancellableTaskIds(JSON.stringify(tasks), "r1")).toEqual(["n1:7", "n2:3"]);
  });

  it("ignores odd ids and unreadable bodies", () => {
    const odd = {
      nodes: { n1: { tasks: { "../_shutdown": { cancellable: true, headers: { "X-Opaque-Id": "r1" } } } } },
    };
    expect(cancellableTaskIds(JSON.stringify(odd), "r1")).toEqual([]);
    expect(cancellableTaskIds("not json", "r1")).toEqual([]);
    expect(cancellableTaskIds("{}", "r1")).toEqual([]);
  });
});
