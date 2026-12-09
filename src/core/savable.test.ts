import { describe, expect, it } from "vitest";
import { parseRequests } from "./parser";
import { requestBelowComment, savableRequests } from "./savable";

const savable = (doc: string, indexes?: number[]) => {
  const reqs = parseRequests(doc);
  return savableRequests(doc, indexes ? indexes.map((i) => reqs[i]) : reqs);
};

describe("savableRequests", () => {
  it("names a request after the comment line above it", () => {
    expect(savable('# Shipped orders\nGET /orders/_search\n{\n  "size": 2\n}\n')).toEqual({
      text: 'GET /orders/_search\n{\n  "size": 2\n}',
      suggestedName: "Shipped orders",
    });
    expect(savable("// Cluster health\nGET _cluster/health")?.suggestedName).toBe("Cluster health");
    expect(savable("## Orders\nGET /orders/_search")?.suggestedName).toBe("Orders");
  });

  it("falls back to the method and path", () => {
    expect(savable("GET _cat/indices?v")?.suggestedName).toBe("GET _cat/indices?v");
    // A blank line separates the comment from the request.
    expect(savable("# Old note\n\nGET /")?.suggestedName).toBe("GET /");
  });

  it("keeps several requests together, with comments between them", () => {
    const doc = '# Setup\nPUT /logs\n\n# Seed\nPOST /logs/_doc\n{ "a": 1 }\n\nGET /other';
    expect(savable(doc, [0, 1])).toEqual({
      text: 'PUT /logs\n\n# Seed\nPOST /logs/_doc\n{ "a": 1 }',
      suggestedName: "Setup",
    });
    expect(savable("GET /a\nGET /b")?.suggestedName).toBe("GET /a +1");
  });

  it("returns null without requests", () => {
    expect(savableRequests("# nothing", [])).toBeNull();
  });
});

describe("requestBelowComment", () => {
  const doc = "GET /a\n\n# Latest orders\n// newest first\nGET /orders/_search\n{}\n\n# loose note\n\nGET /b";
  const reqs = parseRequests(doc);
  const at = (text: string) => doc.indexOf(text) + 2;

  it("finds the request under a block of comment lines", () => {
    expect(requestBelowComment(doc, reqs, at("# Latest"))?.path).toBe("/orders/_search");
    expect(requestBelowComment(doc, reqs, at("// newest"))?.path).toBe("/orders/_search");
  });

  it("ignores comments separated by a blank line and positions outside comments", () => {
    expect(requestBelowComment(doc, reqs, at("# loose"))).toBeNull();
    expect(requestBelowComment(doc, reqs, at("GET /a"))).toBeNull();
    expect(requestBelowComment(doc, reqs, doc.indexOf("{}"))).toBeNull();
    expect(requestBelowComment("# only a comment", [], 3)).toBeNull();
  });
});
