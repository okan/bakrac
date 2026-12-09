import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { requestAtPos, METHODS, type ParsedRequest } from "@/core/parser";
import { getRequests } from "./requestsField";
import {
  CONTAINER_TYPES,
  DATE_TYPES,
  GEO_TYPES,
  KEYWORD_TYPES,
  NUMERIC_TYPES,
  TEXT_TYPES,
  indexExprForPath,
  type FieldInfo,
} from "@/features/connections";
import type { VariableValues } from "@/core/placeholders";
import {
  AGG_CONTAINERS,
  AGG_TYPES,
  ALL_KEYS,
  ARRAY_KEYS,
  BODY_BY_ENDPOINT,
  INDEX_CREATE_BODY,
  INDEX_ENDPOINTS,
  INDEX_SUB_ENDPOINTS,
  KEYS,
  OBJECT_KEYS,
  QUERY_CONTAINERS,
  QUERY_PARAMS,
  QUERY_TYPES,
  ROOT_ENDPOINTS,
  SUB_ENDPOINTS,
  VALUES,
} from "./completions";

interface CompletionDeps {
  getIndices: () => string[];
  /** Resolved lazily and cached by the caller. */
  getFields?: (indexExpr: string) => Promise<FieldInfo[]>;
  getVariables?: () => VariableValues;
}

function applyVariable(name: string) {
  return (view: EditorView, _c: Completion, from: number, to: number) => {
    const hasClose = view.state.sliceDoc(to, to + 1) === "}";
    const insert = hasClose ? name : `${name}}`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + name.length + 1 },
      userEvent: "input.complete",
    });
  };
}

function trailingWord(text: string): string {
  let start = text.length;
  while (start > 0 && /[\w.*-]/.test(text[start - 1])) start--;
  return text.slice(start);
}

function shorten(value: string, max = 40) {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

type FieldFilter = (f: FieldInfo) => boolean;

interface FieldContext {
  kind: "key" | "value";
  filter: FieldFilter;
  boost?: (f: FieldInfo) => number;
  extras?: string[];
  /** What to insert after a field used as a key. */
  keyKind?: "object" | "scalar";
}

const notContainer: FieldFilter = (f) => !CONTAINER_TYPES.has(f.type);
const isNumeric: FieldFilter = (f) => NUMERIC_TYPES.has(f.type);
const isDate: FieldFilter = (f) => DATE_TYPES.has(f.type);
const isKeywordLike: FieldFilter = (f) =>
  KEYWORD_TYPES.has(f.type) ||
  NUMERIC_TYPES.has(f.type) ||
  DATE_TYPES.has(f.type) ||
  f.type === "boolean" ||
  f.type === "ip";
const isText: FieldFilter = (f) => TEXT_TYPES.has(f.type);
const isGeo: FieldFilter = (f) => GEO_TYPES.has(f.type);
const any =
  (...fs: FieldFilter[]): FieldFilter =>
  (f) =>
    fs.some((fn) => fn(f));

const TEXT_QUERIES = new Set([
  "match",
  "match_phrase",
  "match_phrase_prefix",
  "match_bool_prefix",
  "intervals",
  "span_term",
]);
const EXACT_QUERIES = new Set(["term", "terms", "prefix", "wildcard", "regexp", "fuzzy", "terms_set"]);

const AGG_FIELD_FILTER: Record<string, FieldFilter> = {
  terms: isKeywordLike,
  multi_terms: isKeywordLike,
  rare_terms: isKeywordLike,
  significant_terms: isKeywordLike,
  cardinality: isKeywordLike,
  missing: isKeywordLike,
  composite: isKeywordLike,
  avg: any(isNumeric, isDate),
  sum: isNumeric,
  min: any(isNumeric, isDate),
  max: any(isNumeric, isDate),
  stats: any(isNumeric, isDate),
  extended_stats: isNumeric,
  percentiles: isNumeric,
  percentile_ranks: isNumeric,
  median_absolute_deviation: isNumeric,
  boxplot: isNumeric,
  histogram: isNumeric,
  range: isNumeric,
  weighted_avg: isNumeric,
  value_count: notContainer,
  rate: isNumeric,
  date_histogram: isDate,
  date_range: isDate,
  auto_date_histogram: isDate,
  variable_width_histogram: isNumeric,
  ip_range: (f) => f.type === "ip",
  ip_prefix: (f) => f.type === "ip",
  geo_bounds: isGeo,
  geo_centroid: isGeo,
  geo_distance: isGeo,
  geohash_grid: isGeo,
  geotile_grid: isGeo,
  geohex_grid: isGeo,
  geo_line: isGeo,
  significant_text: isText,
  string_stats: any(isText, (f) => KEYWORD_TYPES.has(f.type)),
  categorize_text: isText,
  top_metrics: any(isNumeric, isDate, (f) => KEYWORD_TYPES.has(f.type)),
};

const QUERY_FIELD_FILTER: Record<string, FieldFilter> = {
  exists: notContainer,
  collapse: any((f) => KEYWORD_TYPES.has(f.type), isNumeric),
  knn: (f) => f.type === "dense_vector",
  rank_feature: (f) => f.type === "rank_feature" || f.type === "rank_features",
  distance_feature: any(isDate, (f) => f.type === "geo_point"),
  geo_distance: isGeo,
  geo_bounding_box: isGeo,
  geo_shape: isGeo,
  shape: isGeo,
  semantic: (f) => f.type === "semantic_text",
  sparse_vector: (f) => f.type === "sparse_vector",
  text_expansion: (f) => f.type === "sparse_vector" || f.type === "rank_features",
};

const FIELD_ARRAY_KEYS = new Set([
  "fields",
  "_source",
  "includes",
  "excludes",
  "docvalue_fields",
  "stored_fields",
  "sort",
  "source_fields",
  "matched_fields",
]);

/**
 * True when the innermost object is an aggregation body, e.g. the `{}` after
 * `"terms":` in `"aggs": {"by": {"terms": {}}}` or in a composite source.
 * Names like `terms` and `range` are both queries and aggregations, so this
 * decides which vocabulary applies.
 */
function isAggBody(stack: Frame[]): boolean {
  const grand = stack[stack.length - 3];
  return grand?.key != null && (AGG_CONTAINERS.has(grand.key) || grand.key === "sources");
}

const TEXT_FIRST_PARENTS = new Set(["multi_match", "combined_fields", "query_string", "simple_query_string"]);
const NESTED_OWNERS = new Set(["nested", "reverse_nested", "nested_query"]);
/** Keys whose value is a field name, besides `field` and `path`. */
const FIELD_VALUE_KEYS = new Set(["default_field", "minimum_should_match_field", "_source", "fields", "sort"]);
const SORT_EXTRAS = ["_score", "_doc"];
const preferText = (f: FieldInfo) => (isText(f) ? 1 : 0);
const preferKeywordLike = (f: FieldInfo) => (isKeywordLike(f) ? 1 : 0);

function fieldContext(bc: BodyContext): FieldContext | null {
  const top = bc.stack[bc.stack.length - 1];
  const parent = bc.stack[bc.stack.length - 2];
  if (top?.type === "array") return arrayFieldContext(top, parent);
  if (bc.expectingValue) return valueFieldContext(bc, top?.key ?? null);
  return top ? keyFieldContext(bc.stack, top, parent) : null;
}

function arrayFieldContext(top: Frame, parent: Frame | undefined): FieldContext | null {
  if (top.key === null || !FIELD_ARRAY_KEYS.has(top.key)) return null;
  const textFirst = parent?.key != null && TEXT_FIRST_PARENTS.has(parent.key);
  return {
    kind: "value",
    filter: notContainer,
    boost: textFirst ? preferText : undefined,
    extras: top.key === "sort" ? SORT_EXTRAS : undefined,
  };
}

function valueFieldContext(bc: BodyContext, owner: string | null): FieldContext | null {
  const k = bc.lastKey;
  if (k === "field") return { kind: "value", filter: fieldOptionFilter(bc.stack, owner) };
  if (k === "path" && owner !== null && NESTED_OWNERS.has(owner))
    return { kind: "value", filter: (f) => f.type === "nested" };
  if (k !== null && FIELD_VALUE_KEYS.has(k)) {
    return {
      kind: "value",
      filter: k === "minimum_should_match_field" ? isNumeric : notContainer,
      extras: k === "sort" ? SORT_EXTRAS : undefined,
    };
  }
  return null;
}

function fieldOptionFilter(stack: Frame[], owner: string | null): FieldFilter {
  if (owner === null) return notContainer;
  const inAgg = isAggBody(stack) || !QUERY_FIELD_FILTER[owner];
  if (inAgg && AGG_FIELD_FILTER[owner]) return AGG_FIELD_FILTER[owner];
  return QUERY_FIELD_FILTER[owner] ?? notContainer;
}

function keyFieldContext(stack: Frame[], top: Frame, parent: Frame | undefined): FieldContext | null {
  if (top.type !== "object" || top.key === null || isAggBody(stack)) return null;
  const k = top.key;
  if (TEXT_QUERIES.has(k)) return { kind: "key", filter: notContainer, boost: preferText, keyKind: "scalar" };
  if (EXACT_QUERIES.has(k)) return { kind: "key", filter: notContainer, boost: preferKeywordLike, keyKind: "scalar" };
  if (k === "range") return { kind: "key", filter: any(isNumeric, isDate, (f) => f.type === "ip"), keyKind: "object" };
  if (k === "sort") return { kind: "key", filter: notContainer, extras: SORT_EXTRAS, keyKind: "scalar" };
  if (k === "fields" && parent?.key === "highlight")
    return { kind: "key", filter: any(isText, (f) => KEYWORD_TYPES.has(f.type)), keyKind: "object" };
  if (QUERY_TYPES.includes(k) && !KEYS[k] && k !== "match_all" && k !== "match_none") {
    return { kind: "key", filter: notContainer, keyKind: "object" };
  }
  return null;
}

interface Frame {
  key: string | null;
  type: "object" | "array";
}

interface BodyContext {
  stack: Frame[];
  expectingValue: boolean;
  lastKey: string | null;
  inString: boolean;
  stringStart: number;
}

type WalkState = Pick<BodyContext, "stack" | "expectingValue" | "lastKey">;

function analyzeBody(text: string): BodyContext {
  const state: WalkState = { stack: [], expectingValue: false, lastKey: null };
  let i = 0;
  while (i < text.length) {
    if (text[i] === '"') {
      const end = stringEnd(text, i);
      if (end === -1) return { ...state, inString: true, stringStart: i };
      i = afterString(text, i, end, state);
      continue;
    }
    const comment = commentEnd(text, i);
    if (comment !== -1) {
      i = comment;
      continue;
    }
    applyStructural(state, text[i]);
    i++;
  }
  return { ...state, inString: false, stringStart: -1 };
}

function stringEnd(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "\\") i += 2;
    else if (text[i] === '"') return i + 1;
    else i++;
  }
  return -1;
}

function commentEnd(text: string, i: number): number {
  const ch = text[i];
  const next = text[i + 1];
  if (ch === "/" && next === "*") {
    const end = text.indexOf("*/", i + 2);
    return end === -1 ? text.length : end + 2;
  }
  const lineComment = (ch === "/" && next === "/") || (ch === "#" && /(^|\n)[ \t]*$/.test(text.slice(0, i)));
  if (!lineComment) return -1;
  const newline = text.indexOf("\n", i);
  return newline === -1 ? text.length : newline;
}

function afterString(text: string, start: number, end: number, state: WalkState): number {
  let j = end;
  while (j < text.length && /\s/.test(text[j])) j++;
  if (text[j] === ":") {
    state.lastKey = text.slice(start + 1, end - 1);
    state.expectingValue = true;
    return j + 1;
  }
  state.expectingValue = false;
  return end;
}

function applyStructural(state: WalkState, ch: string) {
  if (ch === "{" || ch === "[") {
    state.stack.push({ key: state.lastKey, type: ch === "{" ? "object" : "array" });
    if (ch === "{") state.lastKey = null;
    state.expectingValue = false;
  } else if (ch === "}" || ch === "]" || ch === ",") {
    if (ch !== ",") state.stack.pop();
    const top = state.stack[state.stack.length - 1];
    state.lastKey = top?.type === "array" ? top.key : null;
    state.expectingValue = false;
  }
}

function rootKeys(method: string, path: string): string[] {
  for (const [re, keys] of BODY_BY_ENDPOINT) if (re.test(path)) return keys;
  const firstSeg = path.replace(/^\/+/, "").split("?")[0].split("/")[0];
  return method === "PUT" && firstSeg && !firstSeg.startsWith("_") ? INDEX_CREATE_BODY : ALL_KEYS;
}

function keysFor(stack: Frame[], method: string, path: string): string[] {
  const top = stack[stack.length - 1];
  if (!top) return rootKeys(method, path);
  if (top.type === "array") return [];
  const k = top.key;
  if (k === null) return keysFor(stack.slice(0, -1), method, path);
  const parentKey = stack[stack.length - 2]?.key ?? null;
  if (parentKey !== null && AGG_CONTAINERS.has(parentKey)) return [...AGG_TYPES, "aggs", "aggregations", "meta"];
  if (AGG_CONTAINERS.has(k)) return [];
  if (QUERY_CONTAINERS.has(k)) return QUERY_TYPES;
  if (parentKey === "fields" && stack[stack.length - 3]?.key === "highlight") return KEYS["field:highlight_fields"];
  const fieldKeys = parentKey === null ? undefined : KEYS[`field:${parentKey}`];
  return fieldKeys ?? KEYS[k] ?? (QUERY_TYPES.includes(k) ? [] : ALL_KEYS);
}

function endpointKey(path: string): string | null {
  const segs = path.split("?")[0].replace(/^\/+/, "").split("/");
  const special = segs.filter((s) => s.startsWith("_"));
  return special.length ? special[special.length - 1] : null;
}

const PARAM_FLAGS = new Set([
  "pretty",
  "human",
  "v",
  "help",
  "error_trace",
  "detailed",
  "local",
  "include_defaults",
  "flat_settings",
]);
const CAT_INDEX_APIS = new Set(["indices", "shards", "segments", "recovery", "count", "aliases"]);
const NODE_METRIC_APIS = ["stats", "hot_threads", "usage"];
const NODE_SUB_ENDPOINTS = [...NODE_METRIC_APIS, "info"];

type PathCompletions = { from: number; options: Completion[] } | null;

const endpointOptions = (names: string[]): Completion[] =>
  names.map((e) => ({ label: e, type: "keyword", detail: "endpoint" }));

function pathCompletions(pathBefore: string, deps: CompletionDeps): PathCompletions {
  const q = pathBefore.indexOf("?");
  return q === -1 ? segmentCompletions(pathBefore, deps) : paramCompletions(pathBefore, q);
}

function paramCompletions(pathBefore: string, q: number): PathCompletions {
  const query = pathBefore.slice(q + 1);
  const partial = query.slice(query.lastIndexOf("&") + 1);
  if (partial.includes("=")) return null;
  const ep = endpointKey(pathBefore.slice(0, q));
  const names = new Set<string>([...QUERY_PARAMS["*"], ...((ep && QUERY_PARAMS[ep]) || [])]);
  if (ep && ep !== "_cat" && pathBefore.includes("_cat/")) QUERY_PARAMS._cat.forEach((p) => names.add(p));
  const used = new Set(query.split("&").map((p) => p.split("=")[0]));
  return {
    from: pathBefore.length - partial.length,
    options: Array.from(names)
      .filter((p) => !used.has(p))
      .map((p) => ({ label: p, type: "property", apply: PARAM_FLAGS.has(p) ? p : `${p}=`, detail: "param" })),
  };
}

function segmentCompletions(pathBefore: string, deps: CompletionDeps): PathCompletions {
  const segs = pathBefore.replace(/^\/+/, "").split("/");
  const partial = segs[segs.length - 1];
  const prev = segs.slice(0, -1);
  const from = pathBefore.length - partial.length;
  const indices = () => deps.getIndices().map((i): Completion => ({ label: i, type: "variable", detail: "index" }));
  if (prev.length === 0) {
    const comma = partial.lastIndexOf(",");
    if (comma !== -1) return { from: from + comma + 1, options: [...indices(), { label: "_all", type: "keyword" }] };
    return { from, options: [...endpointOptions(ROOT_ENDPOINTS), ...indices()] };
  }
  const options = laterSegmentOptions(prev, indices);
  return options ? { from, options } : null;
}

function laterSegmentOptions(prev: string[], indices: () => Completion[]): Completion[] | null {
  const first = prev[0];
  const last = prev[prev.length - 1];
  if (prev.length === 1 && SUB_ENDPOINTS[last]) {
    const withIndices = last === "_alias" || last === "_aliases";
    return [...endpointOptions(SUB_ENDPOINTS[last]), ...(withIndices ? indices() : [])];
  }
  if (prev.length === 2 && first === "_cat" && CAT_INDEX_APIS.has(last)) return indices();
  return first.startsWith("_") ? apiSegmentOptions(first, last, prev.length) : indexSegmentOptions(last, prev.length);
}

function indexSegmentOptions(last: string, depth: number): Completion[] | null {
  if (depth === 1) return endpointOptions(INDEX_ENDPOINTS);
  return INDEX_SUB_ENDPOINTS[last] ? endpointOptions(INDEX_SUB_ENDPOINTS[last]) : null;
}

function apiSegmentOptions(first: string, last: string, depth: number): Completion[] | null {
  if (first === "_cluster" && last === "allocation") return endpointOptions(["explain"]);
  if (first === "_nodes" && depth >= 2 && !NODE_METRIC_APIS.includes(last)) return endpointOptions(NODE_SUB_ENDPOINTS);
  if (first === "_snapshot" && depth === 2) return endpointOptions(["_status", "_verify", "_cleanup"]);
  return null;
}

function quotedRange(view: EditorView, from: number) {
  const head = view.state.selection.main.head;
  const start = view.state.sliceDoc(from - 1, from) === '"' ? from - 1 : from;
  const end = view.state.sliceDoc(head, head + 1) === '"' ? head + 1 : head;
  return { from: start, to: end };
}

function applyKey(key: string, hasColonAfter: boolean, kind: "object" | "array" | "scalar") {
  return (view: EditorView, _c: Completion, rangeFrom: number) => {
    const { from, to } = quotedRange(view, rangeFrom);
    let insert: string;
    let cursor: number;
    if (hasColonAfter) {
      insert = `"${key}"`;
      cursor = from + insert.length;
    } else if (kind === "object") {
      insert = `"${key}": {}`;
      cursor = from + insert.length - 1;
    } else if (kind === "array") {
      insert = `"${key}": []`;
      cursor = from + insert.length - 1;
    } else {
      insert = `"${key}": `;
      cursor = from + insert.length;
    }
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: cursor }, userEvent: "input.complete" });
  };
}

function applyValue(value: string | boolean) {
  return (view: EditorView, _c: Completion, rangeFrom: number) => {
    const { from, to } = quotedRange(view, rangeFrom);
    const insert = typeof value === "boolean" ? String(value) : `"${value}"`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: "input.complete",
    });
  };
}

const BODY_VALID_FOR = /^[\w.*-]*$/;
const INDEX_VALUE_KEYS = new Set(["index", "indices", "_index"]);

interface BodySite {
  from: number;
  hasColonAfter: boolean;
  /** Nothing typed and nothing invites a popup; stay silent unless asked. */
  quiet: boolean;
  /** The text before the cursor ends with `:` or whitespace. */
  afterSeparator: boolean;
}

export function createConsoleCompletion(deps: CompletionDeps) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const { state, pos } = ctx;
    const line = state.doc.lineAt(pos);
    const before = line.text.slice(0, pos - line.from);
    const after = line.text.slice(pos - line.from);

    const variables = variableCompletions(before, pos, deps);
    if (variables !== undefined) return variables;

    const current = requestAtPos(getRequests(state), pos);
    const insideBody = current !== null && current.body !== "" && pos >= current.bodyFrom && pos <= current.bodyTo;
    const method = insideBody ? null : methodCompletions(ctx, before, line.from);
    if (method) return method;

    const mPath = /^\s*(GET|POST|PUT|DELETE|HEAD|PATCH)\s+(\S*)$/i.exec(before);
    if (mPath) return pathLineCompletions(mPath[2], line.from + before.length, deps);

    if (!current || pos < current.bodyFrom - 1) return null;
    return bodyCompletions(ctx, current, before, after, deps);
  };
}

/** Undefined when the cursor is not in a placeholder. `$${` is the literal-text escape, so no suggestions there. */
function variableCompletions(before: string, pos: number, deps: CompletionDeps): CompletionResult | null | undefined {
  const m = /(?:^|[^$])\$\{([A-Za-z0-9_.-]*)$/.exec(before);
  if (!m || !deps.getVariables) return undefined;
  const options: Completion[] = [...deps.getVariables()].map(([name, value]) => ({
    label: name,
    type: "variable",
    detail: shorten(value),
    apply: applyVariable(name),
  }));
  return options.length ? { from: pos - m[1].length, options, validFor: /^[A-Za-z0-9_.-]*$/ } : null;
}

function methodCompletions(ctx: CompletionContext, before: string, lineFrom: number): CompletionResult | null {
  const m = /^\s*([A-Za-z]*)$/.exec(before);
  if (!m || (m[1].length === 0 && !ctx.explicit)) return null;
  const options: Completion[] = METHODS.map((name) => ({ label: name, type: "keyword", apply: `${name} ` }));
  return { from: lineFrom + before.length - m[1].length, options, validFor: /^[A-Za-z]*$/ };
}

/** `cursor` is the document position after `pathBefore`. */
function pathLineCompletions(pathBefore: string, cursor: number, deps: CompletionDeps): CompletionResult | null {
  const res = pathCompletions(pathBefore, deps);
  if (!res) return null;
  return { from: cursor - pathBefore.length + res.from, options: res.options, validFor: /^[\w.*,-]*$/ };
}

async function bodyCompletions(
  ctx: CompletionContext,
  req: ParsedRequest,
  before: string,
  after: string,
  deps: CompletionDeps,
): Promise<CompletionResult | null> {
  const bodyStart = Math.min(req.bodyFrom, ctx.pos);
  const bc = analyzeBody(ctx.state.doc.sliceString(bodyStart, ctx.pos));
  const site = bodySite(ctx, bc, bodyStart, before, after);

  const fieldCtx = fieldContext(bc);
  if (fieldCtx && deps.getFields) {
    if (site.quiet && !(fieldCtx.kind === "value" && site.afterSeparator)) return null;
    const options = await fieldOptions(ctx, req.path, bc, fieldCtx, site, deps.getFields);
    if (options === null) return null;
    if (options.length) return { from: site.from, options, validFor: BODY_VALID_FOR };
  }

  if (bc.expectingValue) {
    const options = valueOptions(bc, deps);
    if (!options.length || (site.quiet && !site.afterSeparator)) return null;
    return { from: site.from, options, validFor: BODY_VALID_FOR };
  }
  return keyCompletions(bc, req, site);
}

function bodySite(ctx: CompletionContext, bc: BodyContext, bodyStart: number, before: string, after: string): BodySite {
  const word = trailingWord(before);
  return {
    // Inside a string the range starts after the opening quote so CodeMirror
    // matches the typed text against labels; apply() widens it to the quotes.
    from: bc.inString ? bodyStart + bc.stringStart + 1 : ctx.pos - word.length,
    hasColonAfter: /^\s*:/.test(after.startsWith('"') ? after.slice(1) : after),
    // Without typed text, only pop up when the user asked or a quote/colon invites it.
    quiet: !ctx.explicit && !bc.inString && word.length === 0,
    afterSeparator: /[:\s]$/.test(before),
  };
}

/** Null when the request was aborted. */
async function fieldOptions(
  ctx: CompletionContext,
  path: string,
  bc: BodyContext,
  fc: FieldContext,
  site: BodySite,
  getFields: (indexExpr: string) => Promise<FieldInfo[]>,
): Promise<Completion[] | null> {
  const fields = await getFields(indexExprForPath(path));
  if (ctx.aborted) return null;
  const asKey = fc.kind === "key";
  const options: Completion[] = fields.filter(fc.filter).map((f) => ({
    label: f.name,
    type: "variable",
    detail: f.type,
    boost: fc.boost?.(f) ?? 0,
    apply: asKey ? applyKey(f.name, site.hasColonAfter, fc.keyKind ?? "scalar") : applyValue(f.name),
  }));
  for (const x of fc.extras ?? []) {
    options.push({
      label: x,
      type: "keyword",
      boost: -1,
      apply: asKey ? applyKey(x, site.hasColonAfter, "scalar") : applyValue(x),
    });
  }
  const values = bc.expectingValue && bc.lastKey ? VALUES[bc.lastKey] : undefined;
  if (options.length && values) {
    for (const v of values)
      options.push({ label: String(v), type: "keyword", apply: applyValue(v), detail: "value", boost: 2 });
  }
  return options;
}

function valueOptions(bc: BodyContext, deps: CompletionDeps): Completion[] {
  const values = bc.lastKey ? VALUES[bc.lastKey] : undefined;
  const options: Completion[] = (values ?? []).map((v) => ({
    label: String(v),
    type: typeof v === "boolean" ? "keyword" : "string",
    apply: applyValue(v),
    detail: "value",
  }));
  if (bc.lastKey !== null && INDEX_VALUE_KEYS.has(bc.lastKey)) {
    options.push(
      ...deps.getIndices().map((i) => ({ label: i, type: "variable", apply: applyValue(i), detail: "index" })),
    );
  }
  return options;
}

function keyCompletions(bc: BodyContext, req: ParsedRequest, site: BodySite): CompletionResult | null {
  const top = bc.stack[bc.stack.length - 1];
  if (top?.type === "array" || site.quiet) return null;
  const keys = keysFor(bc.stack, req.method, req.path);
  if (!keys.length) return null;
  const inQuery = QUERY_CONTAINERS.has(top?.key ?? "");
  const parentKey = bc.stack[bc.stack.length - 2]?.key;
  const inAggs = top !== undefined && parentKey != null && AGG_CONTAINERS.has(parentKey);
  const options: Completion[] = keys.map((k) => ({
    label: k,
    type: keyType(k),
    apply: applyKey(k, site.hasColonAfter, keyValueKind(k)),
    detail: keyDetail(k, inQuery, inAggs),
  }));
  return { from: site.from, options, validFor: BODY_VALID_FOR };
}

function keyType(k: string): string {
  if (QUERY_TYPES.includes(k)) return "class";
  return AGG_TYPES.includes(k) ? "function" : "property";
}

function keyValueKind(k: string): "object" | "array" | "scalar" {
  if (ARRAY_KEYS.has(k)) return "array";
  return OBJECT_KEYS.has(k) ? "object" : "scalar";
}

function keyDetail(k: string, inQuery: boolean, inAggs: boolean): string | undefined {
  if (inQuery && QUERY_TYPES.includes(k)) return "query";
  if (inAggs && AGG_TYPES.includes(k)) return "agg";
  return undefined;
}
