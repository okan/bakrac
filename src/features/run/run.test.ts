import { describe, expect, it } from "vitest";
import { parseRequests } from "@/core/parser";
import { confirmationPhrase, prepareRequests, productionConfirmation } from "./run";

const values = new Map([
  ["index", "orders"],
  ["size", "5"],
]);
const doc = `GET /\${index}/_search
{"size": "\${size}"}

DELETE /\${index}

POST /\${index}/_doc
{"a": 1}

POST /\${index}/_delete_by_query
{"query": {"match_all": {}}}

PUT /\${missing}
`;

describe("prepareRequests", () => {
  it("resolves paths and bodies but keeps the original request", () => {
    const [search] = prepareRequests(parseRequests(doc), values);
    expect(search.path).toBe("/orders/_search");
    expect(JSON.parse(search.body)).toEqual({ size: 5 });
    expect(search.original.path).toBe("/${index}/_search");
    expect(search.missing).toEqual([]);
  });
  it("reports undefined variables", () => {
    const prepared = prepareRequests(parseRequests(doc), values);
    expect(prepared[4].missing).toEqual(["missing"]);
  });
});

describe("productionConfirmation", () => {
  const prepared = prepareRequests(parseRequests(doc), values);
  it("asks only on production, listing resolved writes", () => {
    expect(productionConfirmation(prepared, "local")).toBeNull();
    expect(productionConfirmation(prepared, "test")).toBeNull();
    expect(productionConfirmation(prepared, undefined)).toBeNull();
    expect(productionConfirmation(prepared, "production")).toEqual([
      { method: "DELETE", path: "/orders", irreversible: true, reason: "deletes data" },
      { method: "POST", path: "/orders/_doc", irreversible: false },
      {
        method: "POST",
        path: "/orders/_delete_by_query",
        irreversible: true,
        reason: "deletes every matching document",
      },
    ]);
  });
  it("does not ask for read-only batches", () => {
    expect(productionConfirmation(prepared.slice(0, 1), "production")).toBeNull();
  });
});

describe("confirmationPhrase", () => {
  const safe = { method: "POST", path: "/a/_doc", irreversible: false };
  const risky = { method: "DELETE", path: "/a", irreversible: true, reason: "deletes data" };
  it("requires typing only for irreversible batches", () => {
    expect(confirmationPhrase([safe], "prod-eu", "Prod")).toBeNull();
    expect(confirmationPhrase([safe, risky], "prod-eu", "Prod")).toBe("prod-eu");
  });
  it("falls back to the connection name when the cluster name is unknown", () => {
    expect(confirmationPhrase([risky], undefined, "Prod")).toBe("Prod");
  });
});
