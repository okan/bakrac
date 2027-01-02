import { describe, expect, it } from "vitest";
import { JsonNumber, parseJsonValue, stringifyJson } from "./jsonValue";

describe("parseJsonValue", () => {
  it("matches JSON.parse for values inside the safe integer range", () => {
    const text = '{ "n": [0, -2, 9007199254740991, 1.5, true, null, "9223372036854775807"] }';
    expect(parseJsonValue(text)?.value).toEqual(JSON.parse(text));
  });

  it("keeps integers that JSON.parse would round", () => {
    const parsed = parseJsonValue('{"id":9223372036854775807,"u":18446744073709551615}')?.value as {
      id: JsonNumber;
      u: JsonNumber;
    };
    expect(parsed.id).toBeInstanceOf(JsonNumber);
    expect(parsed.id.raw).toBe("9223372036854775807");
    expect(parsed.u.raw).toBe("18446744073709551615");
    expect(JSON.parse('{"id":9223372036854775807}').id).toBe(9223372036854776000);
  });

  it("returns null for invalid JSON", () => {
    expect(parseJsonValue("{")).toBeNull();
  });
});

describe("stringifyJson", () => {
  it("pretty-prints like JSON.stringify for safe values", () => {
    const value = JSON.parse('{"a":1,"b":[true,null,{"c":"x"}]}');
    expect(stringifyJson(value, 2)).toBe(JSON.stringify(value, null, 2));
    expect(stringifyJson(value)).toBe(JSON.stringify(value));
    expect(stringifyJson({})).toBe("{}");
    expect(stringifyJson([])).toBe("[]");
  });

  it("writes unsafe integers with their original digits", () => {
    const value = parseJsonValue('{"id":9223372036854775807}')!.value;
    expect(stringifyJson(value, 2)).toBe('{\n  "id": 9223372036854775807\n}');
    expect(stringifyJson(value)).toBe('{"id":9223372036854775807}');
  });
});
