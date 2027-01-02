import { parseJson, type JsonNode } from "./json";

/** An integer JSON.parse would round, kept as the original token. */
export class JsonNumber {
  constructor(readonly raw: string) {}
}

const INTEGER = /^-?(?:0|[1-9]\d*)$/;

/** Parses JSON and keeps integers outside Number's safe range as JsonNumber. */
export function parseJsonValue(text: string): { value: unknown } | null {
  const parsed = parseJson(text);
  if ("error" in parsed) return null;
  return { value: fromNode(text, parsed.value) };
}

function fromNode(text: string, node: JsonNode): unknown {
  switch (node.kind) {
    case "object": {
      const value: Record<string, unknown> = {};
      for (const member of node.members) value[member.key] = fromNode(text, member.value);
      return value;
    }
    case "array":
      return node.items.map((item) => fromNode(text, item));
    case "string":
      return node.value;
    case "literal":
      return literalValue(text.slice(node.from, node.to));
  }
}

function literalValue(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (INTEGER.test(raw)) {
    const n = Number(raw);
    if (Number.isSafeInteger(n)) return n;
    return new JsonNumber(raw);
  }
  return Number(raw);
}

/** Pretty or compact JSON that writes JsonNumber tokens unchanged. */
export function stringifyJson(value: unknown, space = 0): string {
  return write(value, space, 0);
}

function write(value: unknown, space: number, depth: number): string {
  if (value instanceof JsonNumber) return value.raw;
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
    case "number":
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "object":
      return Array.isArray(value) ? writeArray(value, space, depth) : writeObject(value, space, depth);
    default:
      return "null";
  }
}

function writeArray(items: unknown[], space: number, depth: number): string {
  if (items.length === 0) return "[]";
  if (space === 0) return `[${items.map((item) => write(item, 0, 0)).join(",")}]`;
  const inner = indent(space, depth + 1);
  const outer = indent(space, depth);
  return `[\n${items.map((item) => inner + write(item, space, depth + 1)).join(",\n")}\n${outer}]`;
}

function writeObject(value: object, space: number, depth: number): string {
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  if (space === 0) {
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${write(item, 0, 0)}`).join(",")}}`;
  }
  const inner = indent(space, depth + 1);
  const outer = indent(space, depth);
  const body = entries
    .map(([key, item]) => `${inner}${JSON.stringify(key)}: ${write(item, space, depth + 1)}`)
    .join(",\n");
  return `{\n${body}\n${outer}}`;
}

function indent(space: number, depth: number): string {
  return " ".repeat(space * depth);
}
