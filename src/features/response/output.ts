import { searchHits } from "./hits";
import { parseJsonValue, stringifyJson } from "@/core/jsonValue";
import { formatBytes } from "@/core/text";
import type { OutputBlock } from "@/features/run";

export const PRETTY_LIMIT = 20 * 1024 * 1024;
/** The output editor shows at most this many characters; Copy still copies everything. */
export const DISPLAY_LIMIT = 2 * 1024 * 1024;
/** Longer display lines are broken up; CodeMirror lays out each line in full. */
export const MAX_DISPLAY_LINE = 4000;

interface RenderedOutput {
  hits?: unknown[];
  text: string;
  display: string;
  plain: boolean;
  truncated: boolean;
}

interface RenderedBody {
  hits?: unknown[];
  body: string;
  display: string;
  plain: boolean;
  partial: boolean;
}

/**
 * Indents JSON text in one pass without parsing it, so it also works on a
 * prefix cut from a body too large to parse. Strings are copied verbatim.
 */
export function indentJsonText(text: string, indent = "  "): string {
  const out: string[] = [];
  let depth = 0;
  let inString = false;
  let escape = false;
  const newline = () => "\n" + indent.repeat(depth);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out.push(ch);
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    switch (ch) {
      case '"':
        inString = true;
        out.push(ch);
        break;
      case "{":
      case "[":
        depth++;
        out.push(ch, newline());
        break;
      case "}":
      case "]":
        depth = Math.max(0, depth - 1);
        out.push(newline(), ch);
        break;
      case ",":
        out.push(",", newline());
        break;
      case ":":
        out.push(": ");
        break;
      case " ":
      case "\t":
      case "\n":
      case "\r":
        break;
      default:
        out.push(ch);
    }
  }
  return out.join("");
}

/** Rendering is cached per block, so a batch run does not re-format earlier responses. */
const renderCache = new WeakMap<OutputBlock, { rendered: RenderedBody; single: boolean }>();

function renderBody(b: OutputBlock, single: boolean): RenderedBody {
  const cached = renderCache.get(b);
  // A batch skips hit extraction. Recompute if the block is later viewed alone.
  if (cached && (cached.single || !single)) return cached.rendered;
  let rendered: RenderedBody;
  if (b.error) {
    const text = b.stopped ? b.error : `Error: ${b.error}`;
    rendered = { body: text, display: text, plain: true, partial: false };
  } else {
    const r = b.response!;
    const isJson = r.contentType.includes("json") || /^\s*[{[]/.test(r.body);
    if (!isJson) {
      rendered = { body: r.body, display: r.body, plain: true, partial: false };
    } else if (r.body.length > PRETTY_LIMIT) {
      // Too large to parse: keep the raw body for Copy and indent only the visible start.
      rendered = { body: r.body, display: indentJsonText(r.body.slice(0, DISPLAY_LIMIT)), plain: true, partial: true };
    } else {
      const lossless = parseJsonValue(r.body);
      if (lossless) {
        const pretty = stringifyJson(lossless.value, 2);
        const hits = single ? searchHits(lossless.value) : undefined;
        rendered = { body: pretty, display: pretty, plain: false, partial: false, hits };
      } else {
        try {
          // parseJson stops at a depth JSON.parse still accepts.
          const parsed: unknown = JSON.parse(r.body);
          const pretty = JSON.stringify(parsed, null, 2);
          const hits = single ? searchHits(parsed) : undefined;
          rendered = { body: pretty, display: pretty, plain: false, partial: false, hits };
        } catch {
          rendered = { body: r.body, display: r.body, plain: false, partial: false };
        }
      }
    }
  }
  renderCache.set(b, { rendered, single });
  return rendered;
}

function breakLongLines(text: string): string {
  if (!text.split("\n").some((l) => l.length > MAX_DISPLAY_LINE)) return text;
  return text
    .split("\n")
    .map((line) => {
      if (line.length <= MAX_DISPLAY_LINE) return line;
      const parts: string[] = [];
      for (let i = 0; i < line.length; i += MAX_DISPLAY_LINE) parts.push(line.slice(i, i + MAX_DISPLAY_LINE));
      return parts.join("\n");
    })
    .join("\n");
}

function truncateForDisplay(
  display: string,
  fullLength: number,
  partial: boolean,
): { display: string; truncated: boolean } {
  const lines = breakLongLines(display);
  if (lines.length <= DISPLAY_LIMIT && !partial) return { display: lines, truncated: false };
  const cut = lines.length <= DISPLAY_LIMIT ? lines.length : lines.lastIndexOf("\n", DISPLAY_LIMIT);
  const head = lines.slice(0, cut > 0 ? cut : DISPLAY_LIMIT);
  return {
    display: `${head}\n\n# … response truncated: showing the first part of ${formatBytes(fullLength)}. Use Copy for the full body.`,
    truncated: true,
  };
}

export function renderBlocks(blocks: OutputBlock[]): RenderedOutput {
  if (blocks.length === 0) return { text: "", display: "", plain: true, truncated: false };
  const rendered = blocks.map((block) => renderBody(block, blocks.length === 1));
  let text: string;
  let display: string;
  let plain: boolean;
  if (blocks.length === 1) {
    ({ body: text, display, plain } = rendered[0]);
  } else {
    text = blocks.map((b, i) => `${blockHeader(b)}\n${rendered[i].body.trimEnd()}`).join("\n\n");
    display = blocks.map((b, i) => `${blockHeader(b)}\n${rendered[i].display.trimEnd()}`).join("\n\n");
    plain = false;
  }
  const partial = rendered.some((r) => r.partial);
  const result = truncateForDisplay(display, text.length, partial);
  // Highlighting a truncated body would start mid-structure; show it as plain text.
  return {
    text,
    display: result.display,
    plain: plain || result.truncated,
    truncated: result.truncated,
    hits: blocks.length === 1 ? rendered[0].hits : undefined,
  };
}

export function blockHeader(b: OutputBlock): string {
  return `# ${b.method} ${b.path} [${statusLabel(b)}]`;
}

function statusLabel(b: OutputBlock): string {
  if (b.response) return `${b.response.status} ${b.response.statusText}`;
  return b.stopped ? "STOPPED" : "ERROR";
}
